export type SuggestionKind =
  "canon" | "note" | "scene-edit" | "scene-new" | "plot-card" | "timeline-event";
export type SuggestionStatus = "open" | "accepted" | "rejected";
export type EditStatus = "open" | "accepted" | "rejected";

/** One find-and-replace passage in a suggested revision. */
export interface SceneEdit {
  find: string;
  replace: string;
  status?: EditStatus;
}

export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  title: string;
  body: string;
  status: SuggestionStatus;
  created?: string;
  /** The model asked in Joy's chat. Missing when Claude sent it through the connector. */
  source?: string;
  /** scene-edit and note: the scene it belongs to. */
  sceneId?: string | null;
  sceneTitle?: string;
  /** scene-edit: a short hash of the scene text the connector checked the edits against. */
  baseHash?: string;
  edits?: SceneEdit[];
  /** scene-new and plot-card. */
  chapterId?: string | null;
  chapterTitle?: string;
  afterSceneId?: string | null;
  /** canon. */
  entryType?: string | null;
  entryId?: string | null;
  /** plot-card. */
  conflict?: string;
  plotline?: string | null;
  /** timeline-event. */
  timelineId?: string | null;
  year?: number;
  month?: number;
  day?: number;
}

export interface SuggestionFile {
  items: Suggestion[];
}

const KINDS: SuggestionKind[] = [
  "canon",
  "note",
  "scene-edit",
  "scene-new",
  "plot-card",
  "timeline-event",
];

export function emptySuggestions(): SuggestionFile {
  return { items: [] };
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const maybe = (value: unknown) => (typeof value === "string" && value ? value : null);
const status = (value: unknown): SuggestionStatus =>
  value === "accepted" || value === "rejected" ? value : "open";

export function normalizeSuggestions(value: unknown): SuggestionFile {
  const items = Array.isArray((value as { items?: unknown })?.items)
    ? (value as { items: unknown[] }).items
    : [];
  return {
    items: items.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const kind = row.kind as SuggestionKind;
      if (!row.id || !KINDS.includes(kind)) return [];
      const next: Suggestion = {
        id: String(row.id),
        kind,
        title: text(row.title),
        body: text(row.body),
        status: status(row.status),
      };
      if (row.created) next.created = text(row.created);
      if (row.source) next.source = text(row.source);
      if (kind === "scene-edit") {
        const edits = Array.isArray(row.edits) ? row.edits : [];
        next.edits = edits.flatMap((edit) => {
          const value = edit as Record<string, unknown>;
          if (!value || typeof value.find !== "string" || !value.find) return [];
          return [{ find: value.find, replace: text(value.replace), status: status(value.status) }];
        });
        if (!next.edits.length) return [];
        next.sceneId = maybe(row.sceneId);
        if (!next.sceneId) return [];
        next.sceneTitle = text(row.sceneTitle);
        next.baseHash = text(row.baseHash);
      }
      if (kind === "note") next.sceneId = maybe(row.sceneId);
      if (kind === "scene-new") {
        next.chapterId = maybe(row.chapterId);
        if (!next.chapterId) return [];
        next.chapterTitle = text(row.chapterTitle);
        next.afterSceneId = maybe(row.afterSceneId);
      }
      if (kind === "canon") {
        next.entryType = maybe(row.entryType);
        next.entryId = maybe(row.entryId);
      }
      if (kind === "plot-card") {
        next.conflict = text(row.conflict);
        next.chapterId = maybe(row.chapterId);
        next.plotline = maybe(row.plotline);
      }
      if (kind === "timeline-event") {
        next.timelineId = maybe(row.timelineId);
        next.year = Number.isFinite(Number(row.year)) ? Math.trunc(Number(row.year)) : 0;
        next.month = Math.max(1, Math.trunc(Number(row.month) || 1));
        next.day = Math.max(1, Math.trunc(Number(row.day) || 1));
      }
      return [next];
    }),
  };
}

export function reviewSuggestion(
  file: SuggestionFile,
  id: string,
  status: "accepted" | "rejected",
): SuggestionFile {
  return {
    items: file.items.map((item) => (item.id === id ? { ...item, status } : item)),
  };
}

/** Replaces one suggestion, for example after some of its edits were applied. */
export function replaceSuggestion(file: SuggestionFile, next: Suggestion): SuggestionFile {
  return { items: file.items.map((item) => (item.id === next.id ? next : item)) };
}

export function openSuggestions(file: SuggestionFile): Suggestion[] {
  return file.items.filter((item) => item.status === "open");
}

/** "2 suggestions from Claude", or without the name when some came from chat. */
export function waitingLabel(items: Suggestion[]): string {
  const count = `${items.length} ${items.length === 1 ? "suggestion" : "suggestions"}`;
  return items.some((item) => item.source) ? `${count} waiting` : `${count} from Claude`;
}

/** Open suggestions that belong on one scene: revisions and margin notes. */
export function suggestionsForScene(file: SuggestionFile, sceneId: string): Suggestion[] {
  return openSuggestions(file).filter(
    (item) => (item.kind === "scene-edit" || item.kind === "note") && item.sceneId === sceneId,
  );
}

export function kindLabel(kind: SuggestionKind): string {
  return {
    canon: "Canon",
    note: "Margin note",
    "scene-edit": "Revision",
    "scene-new": "New scene",
    "plot-card": "Plot card",
    "timeline-event": "Timeline event",
  }[kind];
}

// --- Applying revisions ------------------------------------------------------------------

export interface EditOutcome {
  body: string;
  /** Indexes of the edits that were applied. */
  applied: number[];
  /** Indexes of the edits whose passage is no longer in the scene exactly once. */
  conflicts: number[];
}

function count(haystack: string, needle: string): number {
  let found = 0;
  for (
    let at = haystack.indexOf(needle);
    at >= 0;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    found += 1;
  }
  return found;
}

/**
 * Applies the chosen edits to the scene's current text. An edit whose passage
 * changed (or now appears more than once) is left out and reported as a conflict,
 * so newer writing is never overwritten.
 */
export function applySceneEdits(body: string, edits: SceneEdit[], chosen: number[]): EditOutcome {
  let next = body;
  const applied: number[] = [];
  const conflicts: number[] = [];
  for (const index of [...chosen].sort((a, b) => a - b)) {
    const edit = edits[index];
    if (!edit) continue;
    if (count(next, edit.find) !== 1) {
      conflicts.push(index);
      continue;
    }
    const at = next.indexOf(edit.find);
    next = next.slice(0, at) + edit.replace + next.slice(at + edit.find.length);
    applied.push(index);
  }
  return { body: next, applied, conflicts };
}

/** Which open edits no longer match the scene, for warning before the writer accepts. */
export function staleEdits(body: string, edits: SceneEdit[]): number[] {
  return edits.flatMap((edit, index) =>
    (edit.status ?? "open") === "open" && count(body, edit.find) !== 1 ? [index] : [],
  );
}

/** Marks edits accepted or rejected and settles the suggestion once none is open. */
export function settleEdits(
  item: Suggestion,
  updates: { index: number; status: "accepted" | "rejected" }[],
): Suggestion {
  const edits = (item.edits ?? []).map((edit, index) => {
    const update = updates.find((entry) => entry.index === index);
    return update ? { ...edit, status: update.status } : edit;
  });
  const open = edits.some((edit) => (edit.status ?? "open") === "open");
  const anyAccepted = edits.some((edit) => edit.status === "accepted");
  return {
    ...item,
    edits,
    status: open ? "open" : anyAccepted ? "accepted" : "rejected",
  };
}

export type DiffPart = { kind: "same" | "removed" | "added"; text: string };

/**
 * A word-level diff between a passage and its replacement, for showing the change
 * with struck-out and highlighted words.
 */
export function wordDiff(before: string, after: string): DiffPart[] {
  // Each word keeps the spaces after it, so a shared space never splits a changed phrase
  // into alternating struck and highlighted words.
  const words = (value: string) => value.match(/^\s+|\S+\s*/g) ?? [];
  const a = words(before);
  const b = words(after);
  // Passages are short, so a plain longest-common-subsequence table is fine.
  const rows = a.length + 1;
  const cols = b.length + 1;
  if (rows * cols > 250_000) {
    return [
      ...(before ? [{ kind: "removed" as const, text: before }] : []),
      ...(after ? [{ kind: "added" as const, text: after }] : []),
    ];
  }
  const table = Array.from({ length: rows }, () => new Uint32Array(cols));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], value: string) => {
    const last = parts[parts.length - 1];
    if (last?.kind === kind) last.text += value;
    else parts.push({ kind, text: value });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      push("removed", a[i]);
      i += 1;
    } else {
      push("added", b[j]);
      j += 1;
    }
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return parts;
}
