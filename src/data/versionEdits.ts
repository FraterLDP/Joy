import { diffArrays } from "diff";
import type { WordChange } from "./editedWord";
import { readProse } from "./manuscriptText";

/** One place where two versions of a scene differ. */
export interface VersionEdit {
  id: string;
  before: string;
  after: string;
  /** Who made it, when Word's Track Changes recorded it. */
  author: string | null;
}

export type VersionPiece = { kind: "same"; text: string } | ({ kind: "edit" } & VersionEdit);

/** What a paragraph says and which words are bold or italic, however its Markdown is written. */
function sayKey(paragraph: string): string {
  const blocks = readProse(paragraph);
  if (blocks[0]?.kind === "rule") return "rule";
  if (blocks.some((block) => block.kind === "image")) return paragraph.trim();
  const parts: { style: string; text: string }[] = [];
  for (const run of blocks.flatMap((block) => [
    ...(block.marker ? [{ text: `${block.marker} `, bold: false, italic: false }] : []),
    ...block.runs,
  ])) {
    const style = `${run.bold ? "b" : ""}${run.italic ? "i" : ""}`;
    const last = parts[parts.length - 1];
    if (last?.style === style) last.text += run.text;
    else parts.push({ style, text: run.text });
  }
  return parts
    .map((part) => `${part.style}|${part.text}`)
    .join("¦")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Where a paragraph says the same thing in both texts, the book's own is kept: Word loses
 * quotes, underlines, and the way Joy writes "&", and none of that is an edit.
 */
export function keepOwnParagraphs(before: string, after: string): string {
  const own = new Map<string, string[]>();
  for (const paragraph of before.split(/\n\s*\n/)) {
    const text = paragraph.trim();
    if (!text) continue;
    const key = sayKey(text);
    own.set(key, [...(own.get(key) ?? []), text]);
  }
  return after
    .split(/\n\s*\n/)
    .map((paragraph) => own.get(sayKey(paragraph))?.shift() ?? paragraph)
    .join("\n\n");
}

const isPicture = (paragraph: string) => readProse(paragraph).some((block) => block.image);

/**
 * Joy does not read pictures from a returned Word file, so one that is missing there was not
 * deleted by the editor. Each goes back below the paragraph it followed in the book.
 */
export function keepOwnPictures(before: string, after: string): string {
  const own = before.split(/\n\s*\n/).map((part) => part.trim());
  const out = after.split(/\n\s*\n/).filter((part) => part.trim());
  let words = 0;
  let previous = "";
  for (const paragraph of own) {
    if (!paragraph) continue;
    if (!paragraph.includes("](assets/") || !isPicture(paragraph)) {
      words += 1;
      previous = paragraph;
      continue;
    }
    if (!out.includes(paragraph)) {
      const beside = previous ? out.lastIndexOf(previous) : -1;
      // A paragraph the editor rewrote is found by its place instead.
      const pictures = out.slice(0, words).filter(isPicture).length;
      const at = beside >= 0 ? beside + 1 : previous ? words + pictures : 0;
      out.splice(Math.min(at, out.length), 0, paragraph);
    }
    previous = paragraph;
  }
  return out.join("\n\n");
}

const TOKEN =
  /<\/?(?:u|span)\b[^>]*>|\s*\n[^\S\n]*\n\s*(?:>[ \t]?)*|^(?:>[ \t]?)+|&(?:amp|lt|gt|quot|nbsp);|\\[^\w\s]|\s+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s]/gu;
const ENTITY: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&nbsp;": " ",
};

function tokenKey(token: string): string {
  if (/^\s+$/.test(token))
    return /\n\s*\n/.test(token) ? "\n\n" : token.includes("\n") ? "\n" : " ";
  if (/^\\[^*_`\\]$/.test(token)) return token.slice(1);
  return ENTITY[token] ?? token;
}

const TAG = /<\/?(?:u|span)\b[^>]*>/g;

/** The words without what Word cannot carry: underlines, quoted-block marks, small headings. */
const carried = (text: string) =>
  text
    .replace(TAG, "")
    .replace(/^(?:>[ \t]?)+/gm, "")
    .replace(/^#{2,6}[ \t]+/gm, "");

/** Puts a passage's own underline tags around its new words, so none is left without its pair. */
function withTags(before: string, after: string): string {
  const tags = before.match(TAG);
  if (!tags || after.match(TAG)) return after;
  const closing = tags.filter((tag) => tag.startsWith("</"));
  return tags.filter((tag) => !tag.startsWith("</")).join("") + after + closing.join("");
}

/** An odd number of asterisks opens italics that it does not close. */
const lopsided = (text: string) => ((text.match(/(?<!\\)\*/g) ?? []).length & 1) === 1;

/** The two texts as a run of kept words and separate edits, each of which can be taken or left. */
export function versionPieces(
  sceneId: string,
  before: string,
  after: string,
  changes: WordChange[] = [],
): VersionPiece[] {
  const a = before.match(TOKEN) ?? [];
  const b = after.match(TOKEN) ?? [];
  const raw: { same: string; before: string; after: string }[] = [];
  let i = 0;
  let j = 0;
  for (const part of diffArrays(a.map(tokenKey), b.map(tokenKey))) {
    const size = part.value.length;
    const last = raw[raw.length - 1];
    if (!part.added && !part.removed) {
      const text = a.slice(i, i + size).join("");
      i += size;
      j += size;
      raw.push({ same: text, before: "", after: "" });
      continue;
    }
    const edit = last && !last.same ? last : { same: "", before: "", after: "" };
    if (edit !== last) raw.push(edit);
    if (part.removed) edit.before += a.slice(i, (i += size)).join("");
    else edit.after += b.slice(j, (j += size)).join("");
  }

  const settled: typeof raw = [];
  for (const item of raw) {
    const last = settled[settled.length - 1];
    const kept = item.same || (carried(item.before) === carried(item.after) ? item.before : "");
    if (kept && last?.same) last.same += kept;
    else if (kept) settled.push({ same: kept, before: "", after: "" });
    else settled.push({ ...item, after: withTags(item.before, item.after) });
  }

  // Edits a space apart are one edit, and italics are never taken by halves.
  const merged: typeof raw = [];
  for (const item of settled) {
    const last = merged[merged.length - 1];
    const waiting = merged[merged.length - 2];
    const joins =
      !item.same &&
      last?.same &&
      waiting &&
      !waiting.same &&
      (/^ +$/.test(last.same) || lopsided(waiting.before) || lopsided(waiting.after));
    if (joins) {
      merged.pop();
      waiting.before += last.same + item.before;
      waiting.after += last.same + item.after;
    } else merged.push({ ...item });
  }
  let count = 0;
  return merged.map((item) =>
    item.same
      ? { kind: "same", text: item.same }
      : {
          kind: "edit",
          id: `${sceneId}:${count++}`,
          before: item.before,
          after: item.after,
          author: authorOf(item.before, item.after, changes),
        },
  );
}

/** A passage as a reader sees it, on one line. */
export const plainWords = (text: string) =>
  carried(text)
    .replace(/&(?:amp|lt|gt|quot|nbsp);/g, (entity) => ENTITY[entity] ?? entity)
    .replace(/\\(?=[^\w\s])/g, "")
    .replace(/(?<!\\)\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

function authorOf(before: string, after: string, changes: WordChange[]): string | null {
  const sides = { removed: plainWords(before), added: plainWords(after) };
  for (const change of changes) {
    const side = sides[change.kind];
    if (!side) continue;
    const short = Math.min(side.length, change.text.length) < 4;
    if (short ? side === change.text : side.includes(change.text) || change.text.includes(side)) {
      return change.author;
    }
  }
  return null;
}

/** The scene's text with the chosen edits taken and the rest left as they were. */
export function joinPieces(pieces: VersionPiece[], taken: (id: string) => boolean): string {
  return pieces
    .map((piece) =>
      piece.kind === "same" ? piece.text : taken(piece.id) ? piece.after : piece.before,
    )
    .join("");
}
