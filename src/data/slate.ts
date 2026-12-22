import { extractJson, normalizeName } from "./canonFill";
import { PLOT_COLORS, type PlotBoard, type PlotCard } from "./plot";
import { fieldsFor, type EntryTemplate } from "./templates";
import type { NodeMeta } from "./types";
import { countWords } from "./words";
import type { CanonEntry } from "./worldTypes";

/**
 * Blank Slate: free writing kept outside every series.
 *
 * A session is one sitting of free writing. It is saved as Markdown under
 * `slate/sessions/<id>.md`. Ideas pulled out of sessions live in an idea bank at
 * `slate/ideas.json` until the writer sends one into a book.
 *
 * Everything here is pure. The store decides what is read, sent and written.
 */

/** The line that starts a new idea inside a session. */
export const IDEA_MARKER = "--- new idea ---";

/** A passage the writer starred as a good bit. */
export interface SlateStar {
  id: string;
  quote: string;
  created: string;
}

/** One timed sprint inside a session. */
export interface SlateSprint {
  started: string;
  minutes: number;
  words: number;
}

export interface SlateSession {
  id: string;
  title: string;
  created: string;
  updated: string;
  words: number;
  stars: SlateStar[];
  sprints: SlateSprint[];
  body: string;
}

export type IdeaKind = "character" | "scene" | "plot" | "place" | "line" | "other";

export const IDEA_KINDS: { id: IdeaKind; label: string }[] = [
  { id: "scene", label: "Scene" },
  { id: "character", label: "Character" },
  { id: "plot", label: "Plot hook" },
  { id: "place", label: "Place" },
  { id: "line", label: "Line worth keeping" },
  { id: "other", label: "Other" },
];

export type IdeaTarget = "scene" | "plot" | "canon";

/** Where an idea was sent. The idea stays in the bank as a record. */
export interface IdeaPlacement {
  target: IdeaTarget;
  targetId: string;
  label: string;
  at: string;
}

export interface SlateIdea {
  id: string;
  kind: IdeaKind;
  title: string;
  body: string;
  /** The session it came from, if any. */
  sessionId: string | null;
  source: "manual" | "ai" | "star";
  created: string;
  updated: string;
  placed: IdeaPlacement[];
}

export interface IdeaBank {
  ideas: SlateIdea[];
}

export function emptyBank(): IdeaBank {
  return { ideas: [] };
}

export function isIdeaKind(value: unknown): value is IdeaKind {
  return IDEA_KINDS.some((kind) => kind.id === value);
}

export function kindLabel(kind: IdeaKind): string {
  return IDEA_KINDS.find((item) => item.id === kind)?.label ?? "Other";
}

/** A new, empty session. Its title is the day it was started. */
export function newSession(id: string, now: Date): SlateSession {
  const iso = now.toISOString();
  return {
    id,
    title: sessionTitleFor(now),
    created: iso,
    updated: iso,
    words: 0,
    stars: [],
    sprints: [],
    body: "",
  };
}

export function sessionTitleFor(date: Date): string {
  const day = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day}, ${time}`;
}

/** Newest first. */
export function sortSessions(sessions: SlateSession[]): SlateSession[] {
  return [...sessions].sort(
    (a, b) => b.created.localeCompare(a.created) || a.title.localeCompare(b.title),
  );
}

/** The marker line is how a session holds several ideas in one sitting. */
export function isMarkerLine(line: string): boolean {
  return line.trim().toLowerCase() === IDEA_MARKER;
}

/** The ideas in a session, in the order they were written. Empty pieces are dropped. */
export function splitIdeas(body: string): string[] {
  const pieces: string[] = [];
  let current: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (isMarkerLine(line)) {
      pieces.push(current.join("\n"));
      current = [];
    } else {
      current.push(line);
    }
  }
  pieces.push(current.join("\n"));
  return pieces.map((piece) => piece.trim()).filter(Boolean);
}

/** Session text with the marker lines left out, for word counts and searching. */
export function sessionProse(body: string): string {
  return splitIdeas(body).join("\n\n");
}

export function sessionWords(body: string): number {
  return countWords(sessionProse(body));
}

/**
 * Insert a marker line at the caret, on a line of its own, and say where the caret goes next.
 * The marker never lands in the middle of a line the writer is typing.
 */
export function insertMarker(body: string, at: number): { body: string; caret: number } {
  const position = Math.max(0, Math.min(at, body.length));
  const before = body.slice(0, position).replace(/[ \t]+$/, "");
  const after = body.slice(position).replace(/^[ \t]+/, "");
  const head =
    before.length === 0
      ? ""
      : before.endsWith("\n\n")
        ? before
        : before.endsWith("\n")
          ? `${before}\n`
          : `${before}\n\n`;
  const tail = after.startsWith("\n") ? after.replace(/^\n+/, "") : after;
  const inserted = `${head}${IDEA_MARKER}\n\n`;
  return { body: `${inserted}${tail}`, caret: inserted.length };
}

/** A short title for a piece of text: its first words, up to about eight. */
export function titleFrom(text: string, max = 8): string {
  const first = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#>*\-\s]+/, "").trim())
    .find(Boolean);
  if (!first) return "Untitled idea";
  const words = first.split(/\s+/);
  const short = words
    .slice(0, max)
    .join(" ")
    .replace(/[,;:.!?]+$/, "");
  return words.length > max ? `${short}…` : short;
}

/** Keep a star only when the passage is still in the session, so stars do not dangle. */
export function liveStars(session: SlateSession): SlateStar[] {
  return session.stars.filter((star) => session.body.includes(star.quote));
}

/** Add a star for a passage. The same passage is starred once. */
export function addStar(
  session: SlateSession,
  quote: string,
  id: string,
  now: string,
): SlateSession {
  const text = quote.trim();
  if (!text || session.stars.some((star) => star.quote === text)) return session;
  return { ...session, stars: [...session.stars, { id, quote: text, created: now }] };
}

export function removeStar(session: SlateSession, id: string): SlateSession {
  return { ...session, stars: session.stars.filter((star) => star.id !== id) };
}

function terms(query: string): string[] {
  return query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function snippetAround(text: string, term: string, radius = 60): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(term);
  if (at < 0) return flat.slice(0, radius * 2);
  const start = Math.max(0, at - radius);
  const end = Math.min(flat.length, at + term.length + radius);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

export interface SlateSessionHit {
  session: SlateSession;
  snippet: string;
}

/** Sessions whose title, text or stars hold every word of the query. Newest first. */
export function searchSessions(sessions: SlateSession[], query: string): SlateSessionHit[] {
  const words = terms(query);
  const sorted = sortSessions(sessions);
  if (words.length === 0) {
    return sorted.map((session) => ({ session, snippet: snippetAround(session.body, "") }));
  }
  const hits: SlateSessionHit[] = [];
  for (const session of sorted) {
    const prose = sessionProse(session.body);
    const haystack =
      `${session.title}\n${prose}\n${session.stars.map((star) => star.quote).join("\n")}`.toLowerCase();
    if (!words.every((word) => haystack.includes(word))) continue;
    hits.push({ session, snippet: snippetAround(prose, words[0] ?? "") });
  }
  return hits;
}

export type IdeaFilter = "open" | "placed" | "all";

/** Ideas that match the query and the filter. Newest first. */
export function searchIdeas(ideas: SlateIdea[], query: string, filter: IdeaFilter): SlateIdea[] {
  const words = terms(query);
  return [...ideas]
    .filter((idea) =>
      filter === "all"
        ? true
        : filter === "open"
          ? idea.placed.length === 0
          : idea.placed.length > 0,
    )
    .filter((idea) => {
      if (words.length === 0) return true;
      const haystack = `${idea.title}\n${idea.body}\n${kindLabel(idea.kind)}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort((a, b) => b.created.localeCompare(a.created));
}

/** A new idea for the bank. */
export function makeIdea(
  input: {
    kind?: IdeaKind;
    title?: string;
    body: string;
    sessionId?: string | null;
    source?: SlateIdea["source"];
  },
  id: string,
  now: string,
): SlateIdea {
  const body = input.body.trim();
  return {
    id,
    kind: input.kind ?? "other",
    title: input.title?.trim() || titleFrom(body),
    body,
    sessionId: input.sessionId ?? null,
    source: input.source ?? "manual",
    created: now,
    updated: now,
    placed: [],
  };
}

function ideaKey(idea: Pick<SlateIdea, "sessionId" | "body">): string {
  return `${idea.sessionId ?? ""}::${normalizeName(idea.body).slice(0, 400)}`;
}

/** Add ideas to the bank. An idea with the same text from the same session is kept once. */
export function addIdeas(bank: IdeaBank, incoming: SlateIdea[]): { bank: IdeaBank; added: number } {
  const keys = new Set(bank.ideas.map(ideaKey));
  const fresh: SlateIdea[] = [];
  for (const idea of incoming) {
    if (!idea.body.trim()) continue;
    const key = ideaKey(idea);
    if (keys.has(key)) continue;
    keys.add(key);
    fresh.push(idea);
  }
  return { bank: { ideas: [...bank.ideas, ...fresh] }, added: fresh.length };
}

export function updateIdea(bank: IdeaBank, next: SlateIdea): IdeaBank {
  return { ideas: bank.ideas.map((idea) => (idea.id === next.id ? next : idea)) };
}

export function removeIdea(bank: IdeaBank, id: string): IdeaBank {
  return { ideas: bank.ideas.filter((idea) => idea.id !== id) };
}

export function markPlaced(idea: SlateIdea, placement: IdeaPlacement): SlateIdea {
  return { ...idea, placed: [...idea.placed, placement], updated: placement.at };
}

/** Read a stored bank. Anything that is not an idea is skipped, so a hand edit cannot break it. */
export function normalizeBank(value: unknown): IdeaBank {
  const list =
    value && typeof value === "object" && Array.isArray((value as { ideas?: unknown }).ideas)
      ? (value as { ideas: unknown[] }).ideas
      : [];
  const ideas: SlateIdea[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id.trim()) continue;
    if (typeof record.body !== "string" || !record.body.trim()) continue;
    const created = typeof record.created === "string" ? record.created : "";
    ideas.push({
      id: record.id,
      kind: isIdeaKind(record.kind) ? record.kind : "other",
      title:
        typeof record.title === "string" && record.title.trim()
          ? record.title
          : titleFrom(record.body),
      body: record.body,
      sessionId: typeof record.sessionId === "string" ? record.sessionId : null,
      source: record.source === "ai" || record.source === "star" ? record.source : "manual",
      created,
      updated: typeof record.updated === "string" ? record.updated : created,
      placed: Array.isArray(record.placed)
        ? (record.placed as unknown[]).filter(
            (place): place is IdeaPlacement =>
              !!place &&
              typeof place === "object" &&
              typeof (place as IdeaPlacement).targetId === "string" &&
              ["scene", "plot", "canon"].includes((place as IdeaPlacement).target),
          )
        : [],
    });
  }
  return { ideas };
}

/* Pull it apart: ask a model to split a session into ideas. */

export const PULL_APART_PURPOSE = "Pull a Blank Slate session apart";

export const PULL_APART_SYSTEM =
  "You help a novelist sort their own free writing. Use only the text you are given. " +
  "Do not write new prose, do not finish their sentences, and do not judge the writing. " +
  "Answer with JSON only.";

export function pullApartQuestion(): string {
  return [
    "This is a free-writing session. The writer may have moved through several ideas in one sitting.",
    `A line that reads "${IDEA_MARKER}" is where the writer started a new idea on purpose.`,
    "List the distinct ideas in it: characters, scenes, plot hooks, places, and lines worth keeping.",
    "Answer with one JSON object and nothing else, in this shape:",
    '{"ideas":[{"kind":"scene","title":"A short name","text":"The writer\'s own words for this idea"}]}',
    'Rules: kind is one of "character", "scene", "plot", "place", "line", "other".',
    "Keep titles under eight words. For text, copy the writer's own sentences for that idea; shorten only by leaving sentences out.",
    'For "line", give one striking sentence exactly as written. Leave out throat-clearing and false starts.',
  ].join("\n");
}

function clean(value: unknown, max: number): string {
  if (value === null || value === undefined) return "";
  const raw = Array.isArray(value) ? value.map(String).join(" ") : String(value);
  const trimmed = raw.replace(/[ \t]+/g, " ").trim();
  if (/^(n\/a|none|unknown|null|undefined|-)$/i.test(trimmed)) return "";
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

function normalizeKind(raw: unknown): IdeaKind {
  const value = String(raw ?? "")
    .toLowerCase()
    .trim();
  if (isIdeaKind(value)) return value;
  if (/person|people|char|figure/.test(value)) return "character";
  if (/hook|plot|twist|beat|conflict|premise|story/.test(value)) return "plot";
  if (/place|setting|location|world/.test(value)) return "place";
  if (/line|quote|phrase|image|sentence/.test(value)) return "line";
  if (/scene|moment|event/.test(value)) return "scene";
  return "other";
}

export interface PulledIdea {
  kind: IdeaKind;
  title: string;
  body: string;
}

/** Read a model answer into ideas. Bad items are skipped; nothing here touches the session. */
export function parsePulledIdeas(raw: string): { ideas: PulledIdea[]; problem: string | null } {
  let value: unknown;
  try {
    value = extractJson(raw);
  } catch {
    return { ideas: [], problem: "The model's answer was not readable JSON." };
  }
  let list: unknown[] | null = null;
  if (Array.isArray(value)) list = value;
  else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["ideas", "items", "cards", "results"]) {
      if (Array.isArray(record[key])) {
        list = record[key] as unknown[];
        break;
      }
    }
  }
  if (!list) return { ideas: [], problem: "The model's answer had no list of ideas." };
  const ideas: PulledIdea[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const body = clean(record.text ?? record.body ?? record.summary ?? record.idea, 4000);
    const named = clean(record.title ?? record.name, 80);
    if (!body && !named) continue;
    const title = named || titleFrom(body);
    const key = normalizeName(`${title} ${body}`);
    if (seen.has(key)) continue;
    seen.add(key);
    ideas.push({ kind: normalizeKind(record.kind ?? record.type), title, body: body || title });
  }
  return { ideas, problem: null };
}

/* Sending an idea into a book. The idea is copied; the session is never changed. */

/** Books in the project, in binder order, with the series they sit in. */
export function booksIn(nodes: NodeMeta[]): { id: string; title: string }[] {
  const series = nodes.filter((node) => node.kind === "series").sort((a, b) => a.order - b.order);
  const books: { id: string; title: string }[] = [];
  for (const parent of series) {
    for (const book of nodes
      .filter((node) => node.kind === "book" && node.parentId === parent.id)
      .sort((a, b) => a.order - b.order)) {
      books.push({ id: book.id, title: `${book.title} (${parent.title})` });
    }
  }
  // Books without a series parent, if a hand edit left one.
  for (const book of nodes.filter(
    (node) => node.kind === "book" && !series.some((item) => item.id === node.parentId),
  )) {
    books.push({ id: book.id, title: book.title });
  }
  return books;
}

export function chaptersIn(nodes: NodeMeta[], bookId: string): NodeMeta[] {
  return nodes
    .filter((node) => node.kind === "chapter" && node.parentId === bookId)
    .sort((a, b) => a.order - b.order);
}

/** The body of a scene made from an idea. */
export function sceneBodyFor(idea: SlateIdea): string {
  return idea.body.trim();
}

/** A plot card made from an idea, on the named plot line or the first one. */
export function plotCardFor(
  idea: SlateIdea,
  board: PlotBoard,
  plotlineId: string | null,
  chapterId: string | null,
  id: string,
): { board: PlotBoard; card: PlotCard } {
  let plotlines = board.plotlines;
  let line = plotlines.find((item) => item.id === plotlineId) ?? plotlines[0];
  if (!line) {
    line = { id: "main", name: "Main", color: PLOT_COLORS[0] ?? "#8d4e34" };
    plotlines = [line];
  }
  const inCell = board.cards.filter(
    (card) => card.plotlineId === line.id && card.chapterId === chapterId,
  );
  const card: PlotCard = {
    id,
    plotlineId: line.id,
    chapterId,
    sceneId: null,
    title: idea.title || "New card",
    pov: "",
    goal: idea.body,
    conflict: "",
    status: "not-started",
    color: line.color,
    tags: ["blank slate"],
    custom: [],
    order: inCell.reduce((max, item) => Math.max(max, item.order + 1), 0),
  };
  return { board: { ...board, plotlines, cards: [...board.cards, card] }, card };
}

/** The canon entry type an idea most likely belongs to. */
export function entryTypeFor(kind: IdeaKind): string {
  if (kind === "character") return "character";
  if (kind === "place") return "place";
  return "lore";
}

/** A canon entry made from an idea. */
export function canonEntryFor(
  idea: SlateIdea,
  entryType: string,
  templates: EntryTemplate[],
  id: string,
  now: string,
): CanonEntry {
  return {
    id,
    entryType,
    title: idea.title || "Untitled",
    aliases: [],
    tags: ["blank slate"],
    secret: false,
    spoilerLevel: 0,
    fields: fieldsFor(entryType, templates),
    progressions: [],
    links: [],
    body: idea.body,
    created: now,
    updated: now,
  };
}
