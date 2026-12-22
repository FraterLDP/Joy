import { compareDates, type CalendarMonth, type StoryDate } from "./calendar";
import { disagree, readClaims, worldClaims, type Claim, type Trait } from "./descriptions";
import { findMentions, type MentionEntry, type MentionHit } from "./mentions";
import { passageAt, type Passage } from "./passages";

export type IssueType =
  | "conflicting-attribute"
  | "after-death"
  | "out-of-order"
  | "spelling"
  | "progression"
  | "description";

export interface ContinuityIssue {
  key: string;
  type: IssueType;
  summary: string;
  suggestion?: string;
  entryIds: string[];
  sceneIds: string[];
  status: "open" | "resolved" | "ignored";
  /** What disagrees, the earlier one first. Empty when it is not about words in the book. */
  passages: Passage[];
}

export interface ContinuityEntry {
  id: string;
  title: string;
  aliases: string[];
  entryType: string;
  body?: string;
  fields: { key: string; value: string }[];
  progressions: { fieldKey: string; value: string; sceneId: string }[];
}

export interface ContinuityScene {
  id: string;
  title: string;
  body: string;
  order: number;
  /** Where it is, for a project where many scenes are called “Scene 1”. */
  label?: string;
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
  description:
    "Change one of the two. If the change is meant, record it on the character's page, with its scene.",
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
  const hitsIn = mentionReader(input.entries);
  const issues = [
    ...conflictingAttributes(input.entries),
    ...afterDeath(input.entries, input.scenes, hitsIn),
    ...outOfOrder(input.events, input.months),
    ...spellings(input.entries, input.scenes),
    ...progressionClashes(input.entries, input.scenes, hitsIn),
    ...descriptions(input.entries, input.scenes),
  ];
  if (mode === "warning") return issues.map((issue) => ({ ...issue, suggestion: undefined }));
  return issues;
}

function issue(
  type: IssueType,
  summary: string,
  entryIds: string[],
  sceneIds: string[],
  passages: Passage[] = [],
): ContinuityIssue {
  return {
    key: `${type}:${entryIds.join(",")}:${sceneIds.join(",")}:${summary}`,
    type,
    summary,
    suggestion: SUGGESTIONS[type],
    entryIds,
    sceneIds,
    status: "open",
    passages,
  };
}

/**
 * What was read in each scene, kept until its words or the names in World change. A save changes
 * one scene, so the rest of a long series is not read again.
 */
const readings = new Map<string, { names: string; scenes: Map<string, [string, unknown]> }>();

function reader<T>(rule: string, names: string, read: (scene: ContinuityScene) => T) {
  let kept = readings.get(rule);
  if (kept?.names !== names) {
    kept = { names, scenes: new Map() };
    readings.set(rule, kept);
  }
  const { scenes } = kept;
  return (scene: ContinuityScene): T => {
    const text = `${scene.title}\n${scene.body}`;
    const before = scenes.get(scene.id);
    if (before?.[0] === text) return before[1] as T;
    const value = read(scene);
    scenes.set(scene.id, [text, value]);
    return value;
  };
}

type HitsIn = (scene: ContinuityScene) => MentionHit[];

/** Finds the names in a scene once, however many rules ask. */
function mentionReader(entries: ContinuityEntry[]): HitsIn {
  const names = entries.map((entry) => ({
    id: entry.id,
    name: entry.title,
    aliases: entry.aliases,
  }));
  return reader("mentions", JSON.stringify(names), (scene) => {
    const hits = findMentions(scene.body, names);
    const inTitle = findMentions(scene.title, names)
      .filter((hit) => !hits.some((other) => other.entryId === hit.entryId))
      .map((hit) => ({ ...hit, start: 0, end: 0 }));
    return [...hits, ...inTitle];
  });
}

/** The sentence that names someone, choosing one that matches when there is one. */
function naming(scene: ContinuityScene, hits: MentionHit[], entryId: string, best?: RegExp) {
  const all = hits
    .filter((hit) => hit.entryId === entryId && hit.end > hit.start)
    .map((hit) => passageAt(scene.id, scene.body, hit.start, hit.end));
  return (best && all.find((passage) => best.test(passage.text))) ?? all[0] ?? opening(scene);
}

function opening(scene: ContinuityScene): Passage {
  const first = scene.body.search(/\S/);
  if (first < 0) return { sceneId: scene.id, text: scene.title, find: "" };
  return passageAt(scene.id, scene.body, first, first + 1);
}

function word(value: string, flags = "iu"): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value)}(?![\\p{L}\\p{N}])`, flags);
}

const TRAIT: Record<Trait, (name: string, claim: Claim) => string> = {
  eyes: (name, claim) => `${name}'s eyes are ${claim.said}`,
  hair: (name, claim) => `${name}'s hair is ${claim.said}`,
  hand: (name, claim) => `${name} is ${claim.said}-handed`,
};

/** A character described one way in one place and another way later, often a book apart. */
function descriptions(entries: ContinuityEntry[], scenes: ContinuityScene[]): ContinuityIssue[] {
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const place = new Map(
    ordered.map((scene, index) => [scene.id, { index, title: scene.label ?? scene.title }]),
  );
  const people = entries.map((entry) => ({
    id: entry.id,
    name: entry.title,
    aliases: entry.aliases,
    person: entry.entryType === "character" || entry.entryType === "creature",
  }));
  const claims = ordered.flatMap(
    reader("claims", JSON.stringify(people), (scene) => readClaims(scene.id, scene.body, people)),
  );
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const world = worldClaims(entry.id, entry.fields, entry.body ?? "");
    for (const trait of ["eyes", "hair", "hand"] as const) {
      const said = claims.filter((claim) => claim.entryId === entry.id && claim.trait === trait);
      const kept = world.filter((claim) => claim.trait === trait);
      // What World says decides. Without it, the first time the book says anything does.
      const base = kept[0] ?? said[0];
      if (!base) continue;
      const changes = entry.progressions
        .filter((step) => new RegExp(trait.replace(/s$/, ""), "i").test(step.fieldKey))
        .flatMap((step) => place.get(step.sceneId)?.index ?? []);
      const first = said.find((claim) => !kept.some((line) => disagree(line, claim))) ?? base;
      const flagged = new Set<string>();
      for (const claim of said) {
        const { sceneId } = claim.passage;
        const at = place.get(sceneId)!;
        // A change the writer recorded: nothing after it is held to what came before.
        if (changes.some((index) => index <= at.index)) continue;
        if (flagged.has(sceneId) || kept.some((line) => !disagree(line, claim))) continue;
        if (!disagree(base, claim)) continue;
        flagged.add(sceneId);
        const other = first === claim ? base : first;
        const where = other.passage.sceneId
          ? `${place.get(other.passage.sceneId)!.title}`
          : "World";
        const pair = [other.passage, claim.passage];
        if (other.passage.sceneId && place.get(other.passage.sceneId)!.index > at.index)
          pair.reverse();
        found.push({
          ...issue(
            "description",
            `${TRAIT[trait](entry.title, other)} in ${where}, but ${claim.said}${trait === "hand" ? "-handed" : ""} in ${at.title}.`,
            [entry.id],
            [sceneId],
            pair,
          ),
          // Not made from the summary, so renaming a chapter does not bring back what was set aside.
          key: `description:${entry.id}:${sceneId}:${trait}:${other.said}:${claim.said}`,
        });
      }
    }
  }
  return found;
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

function afterDeath(
  entries: ContinuityEntry[],
  scenes: ContinuityScene[],
  hitsIn: HitsIn,
): ContinuityIssue[] {
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const death = entry.progressions.find(
      (item) => /dead|death|died/i.test(`${item.fieldKey} ${item.value}`) && item.sceneId,
    );
    if (!death) continue;
    const deathScene = ordered.find((scene) => scene.id === death.sceneId);
    if (!deathScene) continue;
    const deathOrder = deathScene.order;
    for (const scene of ordered) {
      if (scene.order <= deathOrder) continue;
      if (hitsIn(scene).some((hit) => hit.entryId === entry.id)) {
        found.push(
          issue(
            "after-death",
            `${entry.title} is mentioned in ${scene.title} after they die.`,
            [entry.id],
            [scene.id],
            [
              naming(
                deathScene,
                hitsIn(deathScene),
                entry.id,
                /\b(?:dead|die[ds]?|death|dying|killed|fell|body|grave|last breath)\b/i,
              ),
              naming(scene, hitsIn(scene), entry.id),
            ],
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
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const usual = (place: ContinuityEntry): Passage => {
    for (const scene of ordered) {
      const at = scene.body.search(word(place.title, "u"));
      if (at >= 0) return passageAt(scene.id, scene.body, at, at + place.title.length);
    }
    return { sceneId: "", text: place.title, find: "" };
  };
  const known = places.map((place) => ({
    place,
    names: [place.title, ...place.aliases].map((name) => name.toLowerCase()),
  }));
  // Each odd spelling once, where it first stands in the scene.
  const oddIn = reader(
    "spelling",
    JSON.stringify(known.map((item) => [item.place.id, item.names])),
    (scene) => {
      const first = new Map<string, number>();
      for (const match of scene.body.matchAll(/\b[A-Z][\p{L}'’]+\b/gu))
        if (!first.has(match[0])) first.set(match[0], match.index);
      return [...first].flatMap(([name, at]) => {
        const lower = name.toLowerCase();
        return known.flatMap(({ place, names }) =>
          !names.includes(lower) &&
          names.some((item) => item.length >= 5 && editDistance(item, lower) === 1)
            ? [{ name, at, placeId: place.id }]
            : [],
        );
      });
    },
  );
  for (const scene of scenes) {
    for (const { name, at, placeId } of oddIn(scene)) {
      const place = places.find((item) => item.id === placeId);
      if (!place) continue;
      found.push(
        issue(
          "spelling",
          `${name} in ${scene.title} is one letter from ${place.title}.`,
          [place.id],
          [scene.id],
          [usual(place), passageAt(scene.id, scene.body, at, at + name.length)],
        ),
      );
    }
  }
  return dedupe(found);
}

function progressionClashes(
  entries: ContinuityEntry[],
  scenes: ContinuityScene[],
  hitsIn: HitsIn,
): ContinuityIssue[] {
  const ordered = [...scenes].sort((a, b) => a.order - b.order);
  const found: ContinuityIssue[] = [];
  for (const entry of entries) {
    const fields = new Set(entry.progressions.map((item) => item.fieldKey));
    for (const fieldKey of fields) {
      const steps = entry.progressions.filter((item) => item.fieldKey === fieldKey && item.sceneId);
      const values = [...new Set(steps.map((step) => step.value))];
      if (values.length < 2) continue;
      for (const scene of ordered) {
        if (!hitsIn(scene).some((hit) => hit.entryId === entry.id)) continue;
        const current = valueAt(steps, scene.id, ordered);
        const other = values.find((value) => value !== current && word(value).test(scene.body));
        if (other) {
          const at = scene.body.search(word(other));
          const from = [...ordered]
            .reverse()
            .find(
              (item) =>
                item.order <= scene.order &&
                steps.some((step) => step.sceneId === item.id && step.value === current),
            );
          found.push(
            issue(
              "progression",
              `${entry.title}'s ${fieldKey} is ${current} by ${scene.title}, but the scene still says ${other}.`,
              [entry.id],
              [scene.id],
              [
                from && from.id !== scene.id
                  ? naming(from, hitsIn(from), entry.id, word(current))
                  : { sceneId: "", text: `${fieldKey}: ${current}`, find: "" },
                passageAt(scene.id, scene.body, at, at + other.length),
              ],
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
