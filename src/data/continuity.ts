import { compareDates, type CalendarMonth, type StoryDate } from "./calendar";
import { findMentions, type MentionEntry } from "./mentions";

export type IssueType =
  "conflicting-attribute" | "after-death" | "out-of-order" | "spelling" | "progression";

export interface ContinuityIssue {
  key: string;
  type: IssueType;
  summary: string;
  suggestion?: string;
  entryIds: string[];
  sceneIds: string[];
  status: "open" | "resolved" | "ignored";
}

export interface ContinuityEntry {
  id: string;
  title: string;
  aliases: string[];
  entryType: string;
  fields: { key: string; value: string }[];
  progressions: { fieldKey: string; value: string; sceneId: string }[];
}

export interface ContinuityScene {
  id: string;
  title: string;
  body: string;
  order: number;
}

export interface ContinuityEvent {
  id: string;
  title: string;
  date: StoryDate;
}

/** A binder node, only the fields needed to put scenes in reading order. */
export interface ManuscriptNode {
  id: string;
  parentId: string | null;
  order: number;
}

/**
 * Rank every node in reading order: series, then book, then chapter, then scene.
 * A scene's own `order` is only its place among siblings, so chapter 2's first
 * scene must sort after chapter 1's last scene.
 */
export function readingOrder(nodes: ManuscriptNode[]): Map<string, number> {
  const ids = new Set(nodes.map((node) => node.id));
  const children = new Map<string, ManuscriptNode[]>();
  const roots: ManuscriptNode[] = [];
  for (const node of nodes) {
    if (node.parentId && ids.has(node.parentId)) {
      const list = children.get(node.parentId) ?? [];
      list.push(node);
      children.set(node.parentId, list);
    } else {
      roots.push(node);
    }
  }
  const bySibling = (a: ManuscriptNode, b: ManuscriptNode) =>
    a.order - b.order || a.id.localeCompare(b.id);
  for (const list of children.values()) list.sort(bySibling);
  roots.sort(bySibling);
  const ranks = new Map<string, number>();
  let next = 0;
  const walk = (node: ManuscriptNode) => {
    if (ranks.has(node.id)) return;
    ranks.set(node.id, next);
    next += 1;
    for (const child of children.get(node.id) ?? []) walk(child);
  };
  for (const root of roots) walk(root);
  if (ranks.size < nodes.length) {
    const left = nodes.filter((node) => !ranks.has(node.id)).sort(bySibling);
    for (const node of left) walk(node);
  }
  return ranks;
}

const SUGGESTIONS: Record<IssueType, string> = {
  "conflicting-attribute": "Keep one value for that field.",
  "after-death": "Move the scene earlier, or mark the mention as a memory.",
  "out-of-order": "Sort the timeline by date.",
  spelling: "Add the other spelling as an alias, or correct it in the prose.",
  progression: "Change the later scene or the progression so they agree.",
};

export function findContinuityIssues(
  input: {
    entries: ContinuityEntry[];
    scenes: ContinuityScene[];
    events: ContinuityEvent[];
    months: CalendarMonth[];
  },
  mode: "warning" | "proactive",
): ContinuityIssue[] {
  const issues = [
    ...conflictingAttributes(input.entries),
    ...afterDeath(input.entries, input.scenes),
    ...outOfOrder(input.events, input.months),
    ...spellings(input.entries, input.scenes),
    ...progressionClashes(input.entries, input.scenes),
  ];
  if (mode === "warning") return issues.map((issue) => ({ ...issue, suggestion: undefined }));
  return issues;
}

function issue(
  type: IssueType,
  summary: string,
  entryIds: string[],
  sceneIds: string[],
): ContinuityIssue {
  return {
    key: `${type}:${entryIds.join(",")}:${sceneIds.join(",")}:${summary}`,
    type,
    summary,
    suggestion: SUGGESTIONS[type],
    entryIds,
    sceneIds,
    status: "open",
  };
}

function conflictingAttributes(entries: ContinuityEntry[]): ContinuityIssue[] {
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const seen = new Map<string, string>();
    for (const field of entry.fields) {
      const previous = seen.get(field.key);
      if (previous !== undefined && previous !== field.value) {
        found.push(
          issue(
            "conflicting-attribute",
            `${entry.title} has two values for ${field.key}: ${previous} and ${field.value}.`,
            [entry.id],
            [],
          ),
        );
      }
      seen.set(field.key, field.value);
    }
  }
  return found;
}

function afterDeath(entries: ContinuityEntry[], scenes: ContinuityScene[]): ContinuityIssue[] {
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const mentions = entries.map((entry) => ({
    id: entry.id,
    name: entry.title,
    aliases: entry.aliases,
  }));
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const death = entry.progressions.find(
      (item) => /dead|death|died/i.test(`${item.fieldKey} ${item.value}`) && item.sceneId,
    );
    if (!death) continue;
    const deathOrder = ordered.find((scene) => scene.id === death.sceneId)?.order;
    if (deathOrder === undefined) continue;
    for (const scene of ordered) {
      if (scene.order <= deathOrder) continue;
      if (
        findMentions(`${scene.title}\n${scene.body}`, mentions).some(
          (hit) => hit.entryId === entry.id,
        )
      ) {
        found.push(
          issue(
            "after-death",
            `${entry.title} is mentioned in ${scene.title} after they die.`,
            [entry.id],
            [scene.id],
          ),
        );
      }
    }
  }
  return found;
}

function outOfOrder(events: ContinuityEvent[], months: CalendarMonth[]): ContinuityIssue[] {
  if (events.length < 2) return [];
  const sorted = [...events].sort((a, b) => compareDates(a.date, b.date, months));
  const messy = events.some((event, index) => event.id !== sorted[index]?.id);
  if (!messy) return [];
  return [
    issue(
      "out-of-order",
      "Timeline events are not in date order.",
      [],
      events.map((event) => event.id),
    ),
  ];
}

function spellings(entries: ContinuityEntry[], scenes: ContinuityScene[]): ContinuityIssue[] {
  const places = entries.filter((entry) => entry.entryType === "place" && entry.title.length >= 5);
  const found: ContinuityIssue[] = [];
  for (const scene of scenes) {
    const words = scene.body.match(/\b[A-Z][\p{L}'’]+\b/gu) ?? [];
    for (const word of words) {
      for (const place of places) {
        const names = [place.title, ...place.aliases];
        if (names.some((name) => name.toLowerCase() === word.toLowerCase())) continue;
        if (
          names.some(
            (name) =>
              name.length >= 5 && editDistance(name.toLowerCase(), word.toLowerCase()) === 1,
          )
        ) {
          found.push(
            issue(
              "spelling",
              `${word} in ${scene.title} is one letter from ${place.title}.`,
              [place.id],
              [scene.id],
            ),
          );
        }
      }
    }
  }
  return dedupe(found);
}

function progressionClashes(
  entries: ContinuityEntry[],
  scenes: ContinuityScene[],
): ContinuityIssue[] {
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const mentions: MentionEntry[] = entries.map((entry) => ({
    id: entry.id,
    name: entry.title,
    aliases: entry.aliases,
  }));
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const fields = new Set(entry.progressions.map((item) => item.fieldKey));
    for (const fieldKey of fields) {
      const steps = entry.progressions.filter((item) => item.fieldKey === fieldKey && item.sceneId);
      const values = [...new Set(steps.map((step) => step.value))];
      if (values.length < 2) continue;
      for (const scene of ordered) {
        if (
          !findMentions(`${scene.title}\n${scene.body}`, mentions).some(
            (hit) => hit.entryId === entry.id,
          )
        )
          continue;
        const current = valueAt(steps, scene.id, ordered);
        const other = values.find(
          (value) =>
            value !== current &&
            new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value)}(?![\\p{L}\\p{N}])`, "iu").test(
              scene.body,
            ),
        );
        if (other) {
          found.push(
            issue(
              "progression",
              `${entry.title}'s ${fieldKey} is ${current} by ${scene.title}, but the scene still says ${other}.`,
              [entry.id],
              [scene.id],
            ),
          );
        }
      }
    }
  }
  return found;
}

function valueAt(
  steps: { value: string; sceneId: string }[],
  sceneId: string,
  ordered: ContinuityScene[],
): string {
  const here = ordered.find((scene) => scene.id === sceneId)?.order ?? 0;
  let value = steps[0]?.value ?? "";
  for (const step of steps) {
    const order = ordered.find((scene) => scene.id === step.sceneId)?.order ?? 0;
    if (order <= here) value = step.value;
  }
  return value;
}

function dedupe(issues: ContinuityIssue[]): ContinuityIssue[] {
  const seen = new Set<string>();
  return issues.filter((item) => (seen.has(item.key) ? false : (seen.add(item.key), true)));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function editDistance(left: string, right: string): number {
  if (Math.abs(left.length - right.length) > 1) return 99;
  const rows = Array.from({ length: left.length + 1 }, (_, index) => [index]);
  for (let column = 1; column <= right.length; column += 1) rows[0]?.push(column);
  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      const row = rows[i] ?? [];
      const previous = rows[i - 1] ?? [];
      row[j] = Math.min(
        (previous[j] ?? 99) + 1,
        (row[j - 1] ?? 99) + 1,
        (previous[j - 1] ?? 99) + cost,
      );
    }
  }
  return rows[left.length]?.[right.length] ?? 99;
}

/** Open continuity issues that touch this scene, for the newer side of a compare. */
export function conflictsForScene(
  issues: { sceneIds: string[]; status: string; summary: string }[],
  sceneId: string,
): string[] {
  return issues
    .filter((issue) => issue.status === "open" && issue.sceneIds.includes(sceneId))
    .map((issue) => issue.summary);
}

export function canonChanges(
  before: string,
  after: string,
  entries: MentionEntry[],
): { added: string[]; removed: string[] } {
  const names = (text: string) => new Set(findMentions(text, entries).map((hit) => hit.entryId));
  const earlier = names(before);
  const later = names(after);
  return {
    added: entries
      .filter((entry) => later.has(entry.id) && !earlier.has(entry.id))
      .map((entry) => entry.name),
    removed: entries
      .filter((entry) => earlier.has(entry.id) && !later.has(entry.id))
      .map((entry) => entry.name),
  };
}

export function booksForEntry(
  entryId: string,
  scenes: { bookTitle: string; title: string; body: string }[],
  entries: MentionEntry[],
): string[] {
  const titles = new Set<string>();
  for (const scene of scenes) {
    if (
      findMentions(`${scene.title}\n${scene.body}`, entries).some((hit) => hit.entryId === entryId)
    ) {
      titles.add(scene.bookTitle);
    }
  }
  return [...titles];
}
