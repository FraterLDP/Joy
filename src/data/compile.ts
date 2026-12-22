import { readDesign, type BookDesign } from "./bookDesign";
import { BOOK_FONT_IDS, DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from "./bookFonts";
import type { CompilePresetId, MatterPages } from "./exportBook";

/** Per-book compile choices. Stored beside the manuscript, not inside a scene file. */
export interface BookCompile {
  preset: "" | CompilePresetId;
  penName: string;
  dedication: string;
  copyright: string;
  acknowledgments: string;
  about: string;
  alsoBy: string;
  /** What the writer sends out to sell the book. Never printed in it. */
  blurb?: string;
  synopsis?: string;
  query?: string;
  /** Empty means the plain manuscript PDF. A named trim uses the print-ready page. */
  trim: "" | "5x8" | "5.25x8" | "5.5x8.5" | "6x9" | "custom";
  bleed: boolean;
  customWidth: number;
  customHeight: number;
  /** One of the four older page styles. A design takes its place. */
  interior: "" | "plain" | "novel" | "compact" | "large";
  /** How the pages look, once the writer has been to Page Design. */
  design?: BookDesign;
  /** Empty means Literata in the print PDF and the EPUB. */
  bodyFont: string;
  /** Empty means Source Sans 3 in the print PDF and the EPUB. */
  headingFont: string;
  sceneBreaks: boolean;
  chapterHeadings: boolean;
  frontMatter: boolean;
  /** Chapter synopses are planning notes, so they stay out of the book unless asked for. */
  synopses?: boolean;
  /** Put margin notes in a Word file as comments. */
  noteComments?: boolean;
  page: "letter" | "trade";
  sceneBreakMark: string;
  /** Script only: how to reach the writer, printed on the title page. */
  contact?: string;
  /** Script only: print the names of the acts. */
  acts?: boolean;
}

export interface CompileFile {
  books: Record<string, BookCompile>;
}

const PRESETS = new Set<CompilePresetId>(["submission", "ebook", "print"]);
const TRIM_IDS = new Set(["5x8", "5.25x8", "5.5x8.5", "6x9", "custom"]);
const INTERIORS = new Set(["plain", "novel", "compact", "large"]);
const FIELD_LIMIT = 8_000;
/** A book proposal or a film treatment runs to thousands of words. */
export const LONG_LIMIT = 60_000;

export function emptyCompile(): CompileFile {
  return { books: {} };
}

export function emptyBookCompile(): BookCompile {
  return {
    preset: "",
    penName: "",
    dedication: "",
    copyright: "",
    acknowledgments: "",
    about: "",
    alsoBy: "",
    trim: "",
    bleed: false,
    customWidth: 0,
    customHeight: 0,
    interior: "",
    bodyFont: "",
    headingFont: "",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    page: "letter",
    sceneBreakMark: "#",
  };
}

function numberOrZero(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(20, n) : 0;
}

function clip(value: unknown, most = FIELD_LIMIT): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").slice(0, most) : "";
}

function oneBook(value: unknown): BookCompile | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<BookCompile>;
  const preset = PRESETS.has(raw.preset as CompilePresetId) ? (raw.preset as CompilePresetId) : "";
  const page = raw.page === "trade" ? "trade" : "letter";
  const design = readDesign(raw.design);
  const mark = clip(raw.sceneBreakMark).trim().slice(0, 12) || "#";
  return {
    preset,
    penName: clip(raw.penName).trim(),
    dedication: clip(raw.dedication),
    copyright: clip(raw.copyright),
    acknowledgments: clip(raw.acknowledgments),
    about: clip(raw.about),
    alsoBy: clip(raw.alsoBy),
    ...(clip(raw.blurb).trim() ? { blurb: clip(raw.blurb) } : {}),
    ...(clip(raw.synopsis).trim() ? { synopsis: clip(raw.synopsis, LONG_LIMIT) } : {}),
    ...(clip(raw.query).trim() ? { query: clip(raw.query) } : {}),
    trim: TRIM_IDS.has(raw.trim as BookCompile["trim"]) ? (raw.trim as BookCompile["trim"]) : "",
    bleed: raw.bleed === true,
    customWidth: numberOrZero(raw.customWidth),
    customHeight: numberOrZero(raw.customHeight),
    interior: INTERIORS.has(raw.interior ?? "") ? (raw.interior as BookCompile["interior"]) : "",
    ...(design ? { design } : {}),
    bodyFont: bookFont(raw.bodyFont),
    headingFont: bookFont(raw.headingFont),
    sceneBreaks: raw.sceneBreaks !== false,
    chapterHeadings: raw.chapterHeadings !== false,
    frontMatter: raw.frontMatter !== false,
    ...(raw.synopses === true ? { synopses: true } : {}),
    ...(raw.noteComments === true ? { noteComments: true } : {}),
    ...(clip(raw.contact).trim() ? { contact: clip(raw.contact) } : {}),
    ...(raw.acts === true ? { acts: true } : {}),
    page,
    sceneBreakMark: mark,
  };
}

function isDefaultShape(book: BookCompile): boolean {
  return (
    !book.preset &&
    !book.design &&
    book.sceneBreaks &&
    book.chapterHeadings &&
    book.frontMatter &&
    !book.synopses &&
    !book.noteComments &&
    book.page === "letter" &&
    book.sceneBreakMark === "#" &&
    !book.trim &&
    !book.bleed &&
    (!book.interior || book.interior === "plain") &&
    (!book.bodyFont || book.bodyFont === DEFAULT_BODY_FONT) &&
    (!book.headingFont || book.headingFont === DEFAULT_HEADING_FONT)
  );
}

function bookFont(value: unknown): string {
  return typeof value === "string" && BOOK_FONT_IDS.has(value) ? value : "";
}

/** Drops empty books and unknown presets. A missing file is an empty set of choices. */
export function normalizeCompile(value: unknown): CompileFile {
  const books: Record<string, BookCompile> = {};
  const raw =
    value && typeof value === "object" && "books" in value
      ? (value as { books?: unknown }).books
      : null;
  if (!raw || typeof raw !== "object") return { books };
  for (const [id, book] of Object.entries(raw)) {
    if (!id.trim()) continue;
    const next = oneBook(book);
    if (!next) continue;
    const blank =
      isDefaultShape(next) &&
      !next.penName &&
      !next.dedication.trim() &&
      !next.copyright.trim() &&
      !next.acknowledgments.trim() &&
      !next.about.trim() &&
      !next.alsoBy.trim() &&
      !next.blurb &&
      !next.synopsis &&
      !next.query &&
      !next.contact &&
      !next.acts;
    if (!blank) books[id] = next;
  }
  return { books };
}

export function matterFrom(book: BookCompile): MatterPages {
  return {
    dedication: book.dedication,
    copyright: book.copyright,
    acknowledgments: book.acknowledgments,
    about: book.about,
    alsoBy: book.alsoBy,
  };
}
