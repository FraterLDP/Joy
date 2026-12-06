import { extractJson, normalizeName, type FillChunk } from "./canonFill";
import { PLOT_COLORS, type PlotBoard, type PlotCard, type Plotline } from "./plot";

/**
 * Plot fill: read a book's chapters and propose plot cards for the board.
 * Everything here is pure. The plot desk decides what is sent and what is written.
 */

export interface PlotProposal {
  /** Stable key for the review list: chapter and normalized title. */
  key: string;
  title: string;
  pov: string;
  goal: string;
  conflict: string;
  tags: string[];
  chapterId: string;
  chapterTitle: string;
  /** The plot line the model suggested, by name. May not exist on the board yet. */
  plotline: string;
}

export interface PlotParseResult {
  proposals: PlotProposal[];
  problem: string | null;
}

export const PLOT_FILL_SYSTEM =
  "You outline a novelist's own manuscript as plot cards. Use only the text you are given. " +
  "Do not invent events, do not guess, and do not write new prose. Answer with JSON only.";

/** The instruction sent with every part. It names the plot lines already on the board. */
export function plotFillQuestion(plotlines: Pick<Plotline, "name">[]): string {
  const names = plotlines.map((line) => line.name).filter(Boolean);
  return [
    "Read this passage of a novel and list its main story beats as plot cards, in the order they happen.",
    "Give one card for each scene or turn that moves the story. Most chapters need one to four cards.",
    "Answer with one JSON object and nothing else, in this shape:",
    '{"cards":[{"title":"A short name for the beat","pov":"Whose point of view","goal":"What the point-of-view character wants here","conflict":"What stands in the way","tags":["people and places in it"],"plotline":"Main"}]}',
    "Rules: keep titles under eight words. Fill pov, goal and conflict only when the passage shows them; leave them empty otherwise. Tags are names from the passage.",
    names.length
      ? `Plot lines on the board: ${names.join("; ")}. Put each card on the one it belongs to. Name a new plot line only when a card clearly belongs to none of them.`
      : 'Use "Main" as the plot line unless a card clearly belongs to a separate thread.',
  ].join("\n");
}

function text(value: unknown, max: number): string {
  if (value === null || value === undefined) return "";
  const raw = Array.isArray(value) ? value.map((item) => String(item)).join(", ") : String(value);
  const trimmed = raw.replace(/\s+/g, " ").trim();
  if (/^(n\/a|none|unknown|null|undefined|-)$/i.test(trimmed)) return "";
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

function tagsFrom(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const tag = text(item, 60);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out.slice(0, 12);
}

function listFrom(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["cards", "beats", "scenes", "items", "results", "entries"]) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
    if (typeof record.title === "string") return [record];
  }
  return null;
}

export function proposalKey(chapterId: string, title: string): string {
  return `${chapterId}::${normalizeName(title)}`;
}

/** Read a model answer into plot proposals for one part of a chapter. Bad cards are skipped. */
export function parsePlotProposals(
  raw: string,
  chunk: Pick<FillChunk, "chapterId" | "chapterTitle">,
  fallbackLine: string,
): PlotParseResult {
  let value: unknown;
  try {
    value = extractJson(raw);
  } catch {
    return { proposals: [], problem: "The model's answer was not readable JSON." };
  }
  const list = listFrom(value);
  if (!list) return { proposals: [], problem: "The model's answer had no list of cards." };
  const proposals: PlotProposal[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = text(record.title ?? record.name ?? record.beat, 80);
    if (!title || normalizeName(title).length < 2) continue;
    proposals.push({
      key: proposalKey(chunk.chapterId, title),
      title,
      pov: text(record.pov ?? record.pointOfView ?? record.point_of_view, 80),
      goal: text(record.goal, 300),
      conflict: text(record.conflict, 300),
      tags: tagsFrom(record.tags ?? record.characters),
      chapterId: chunk.chapterId,
      chapterTitle: chunk.chapterTitle,
      plotline: text(record.plotline ?? record.plotLine ?? record.line, 60) || fallbackLine,
    });
  }
  return { proposals: mergePlotProposals([], proposals), problem: null };
}

/** Add new proposals to the running list. A card with the same chapter and title is kept once. */
export function mergePlotProposals(
  current: PlotProposal[],
  incoming: PlotProposal[],
): PlotProposal[] {
  const out = [...current];
  const keys = new Set(out.map((item) => item.key));
  for (const proposal of incoming) {
    if (keys.has(proposal.key)) continue;
    keys.add(proposal.key);
    out.push(proposal);
  }
  return out;
}

/** Leave out proposals that repeat a card already in that chapter. */
export function withoutExisting(proposals: PlotProposal[], board: PlotBoard): PlotProposal[] {
  const existing = new Set(
    board.cards
      .filter((card) => card.chapterId)
      .map((card) => proposalKey(card.chapterId!, card.title)),
  );
  return proposals.filter((proposal) => !existing.has(proposal.key));
}

/** The board's plot line with this name, ignoring case. */
export function lineNamed(board: PlotBoard, name: string): Plotline | null {
  const key = name.trim().toLowerCase();
  return board.plotlines.find((line) => line.name.trim().toLowerCase() === key) ?? null;
}

/**
 * Put an accepted proposal on the board. `lineId` is an existing plot line, or null to use
 * the line the proposal names, made new when the board has no line by that name.
 */
export function acceptPlotProposal(
  board: PlotBoard,
  proposal: PlotProposal,
  lineId: string | null,
  ids: { card: string; line: string },
): PlotBoard {
  let next = board;
  let line = lineId ? (board.plotlines.find((item) => item.id === lineId) ?? null) : null;
  if (!line) line = lineNamed(board, proposal.plotline);
  if (!line) {
    line = {
      id: ids.line,
      name: proposal.plotline.trim() || "Plot line",
      color: PLOT_COLORS[board.plotlines.length % PLOT_COLORS.length] ?? "#8d4e34",
    };
    next = { ...next, plotlines: [...next.plotlines, line] };
  }
  const order = next.cards
    .filter((card) => card.plotlineId === line.id && card.chapterId === proposal.chapterId)
    .reduce((max, card) => Math.max(max, card.order + 1), 0);
  const card: PlotCard = {
    id: ids.card,
    plotlineId: line.id,
    chapterId: proposal.chapterId,
    sceneId: null,
    title: proposal.title,
    pov: proposal.pov,
    goal: proposal.goal,
    conflict: proposal.conflict,
    status: "on-the-page",
    color: line.color,
    tags: proposal.tags,
    custom: [],
    order,
  };
  return { ...next, cards: [...next.cards, card] };
}
