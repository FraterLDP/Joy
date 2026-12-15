import { emphasisRuns, type EmphasisRun } from "./emphasis";
import type { ManuscriptOptions } from "./exportBook";
import { interiorStyle } from "./interior";
import type { BookExport } from "./types";

/**
 * Inside (gutter) margin from KDP's published table, "Margins and alignment",
 * help topic G201857950 (Paperback Manuscript Formatting Guide, read 15 Dec 2026).
 * The page is kdp.amazon.com/en_US/help/topic/G201857950#margin.
 *
 * 24–150 pages 0.375", 151–300 0.5", 301–500 0.625", 501–700 0.75", 701–828 0.875".
 * A file shorter than KDP's 24-page minimum uses the first band.
 * Outside margins on that same table: at least 0.25" with no bleed, at least 0.375" with bleed.
 * Bleed, from the same guide: 0.125" on the top, bottom, and outside edges, not the gutter.
 */
export function gutterInches(pageCount: number): number {
  const pages = Math.max(24, Math.round(pageCount));
  if (pages <= 150) return 0.375;
  if (pages <= 300) return 0.5;
  if (pages <= 500) return 0.625;
  if (pages <= 700) return 0.75;
  return 0.875;
}

export const PRINT_TRIMS = {
  "5x8": { width: 5, height: 8, label: "5 × 8 in" },
  "5.25x8": { width: 5.25, height: 8, label: "5.25 × 8 in" },
  "5.5x8.5": { width: 5.5, height: 8.5, label: "5.5 × 8.5 in" },
  "6x9": { width: 6, height: 9, label: "6 × 9 in" },
} as const;

export type PrintTrim = keyof typeof PRINT_TRIMS | "custom";

const IN = 72;

export interface PrintBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PrintLine {
  text: string;
  size: number;
  align: "left" | "center";
  /** Chapter titles use the heading face. Body lines use the body face. */
  role?: "heading" | "body";
  runs?: EmphasisRun[];
}

export interface PrintSheet {
  kind: "blank" | "opener" | "text";
  /** Printed folio. Null on a chapter opening and on a blank. */
  number: number | null;
  header: string;
  lines: PrintLine[];
}

export interface PrintLayout {
  pageWidth: number;
  pageHeight: number;
  recto: PrintBox;
  verso: PrintBox;
  gutterIn: number;
  outsideIn: number;
  bleedIn: number;
  sheets: PrintSheet[];
}

interface Section {
  title: string;
  lines: PrintLine[];
}

export function layoutPrint(
  book: BookExport,
  options: ManuscriptOptions,
  measure: (text: string, size: number) => number,
): PrintLayout {
  const trim = trimInches(options);
  const bleed = options.print?.bleed === true;
  let gutter = gutterInches(24);
  let sheets = paginate(book, options, measure, trim, bleed, gutter);
  for (let pass = 0; pass < 4; pass += 1) {
    const next = gutterInches(sheets.length);
    if (next === gutter) break;
    gutter = next;
    sheets = paginate(book, options, measure, trim, bleed, gutter);
  }
  const bleedIn = bleed ? 0.125 : 0;
  const outsideIn = bleed ? 0.375 : 0.25;
  return {
    pageWidth: (trim.width + bleedIn) * IN,
    pageHeight: (trim.height + bleedIn * 2) * IN,
    recto: boxFor(trim, bleedIn, gutter, outsideIn, true),
    verso: boxFor(trim, bleedIn, gutter, outsideIn, false),
    gutterIn: gutter,
    outsideIn,
    bleedIn,
    sheets,
  };
}

function trimInches(options: ManuscriptOptions): { width: number; height: number } {
  const id = options.print?.trim;
  if (id && id !== "custom" && id in PRINT_TRIMS) return PRINT_TRIMS[id];
  const width = clamp(options.print?.widthIn ?? 6, 4, 8.5);
  const height = clamp(options.print?.heightIn ?? 9, 6, 11.5);
  return { width, height };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function boxFor(
  trim: { width: number; height: number },
  bleedIn: number,
  gutterIn: number,
  outsideIn: number,
  recto: boolean,
): PrintBox {
  const pageW = (trim.width + bleedIn) * IN;
  const pageH = (trim.height + bleedIn * 2) * IN;
  const gutter = gutterIn * IN;
  const outside = outsideIn * IN;
  const bleed = bleedIn * IN;
  const leftPad = recto ? 0 : bleed;
  const rightPad = recto ? bleed : 0;
  return {
    left: leftPad + (recto ? gutter : outside),
    right: pageW - rightPad - (recto ? outside : gutter),
    top: pageH - bleed - outside,
    bottom: bleed + outside,
  };
}

function paginate(
  book: BookExport,
  options: ManuscriptOptions,
  measure: (text: string, size: number) => number,
  trim: { width: number; height: number },
  bleed: boolean,
  gutter: number,
): PrintSheet[] {
  const bleedIn = bleed ? 0.125 : 0;
  const outsideIn = bleed ? 0.375 : 0.25;
  const sample = boxFor(trim, bleedIn, gutter, outsideIn, true);
  const width = Math.max(36, sample.right - sample.left);
  const sections = sectionsFor(book, options, measure, width);
  const style = interiorStyle(options.interior);
  const sheets: PrintSheet[] = [];
  const author = options.penName.trim() || book.title;
  for (const section of sections) {
    if (sheets.length % 2 === 1) sheets.push(blank());
    const bodyHeight = sample.top - sample.bottom;
    const openerHeight = bodyHeight;
    const followHeight = bodyHeight - 28;
    let index = 0;
    let first = true;
    while (first || index < section.lines.length) {
      const room = (first ? openerHeight : followHeight) / style.leading;
      const take = Math.max(1, Math.floor(room));
      const budget = first ? Math.max(0, take - 1) : take;
      const slice = section.lines.slice(index, index + budget);
      index += slice.length;
      const lines = [
        ...(first && section.title
          ? [
              {
                text: section.title,
                size: style.titleSize,
                align: "center" as const,
                role: "heading" as const,
              },
            ]
          : []),
        ...slice,
      ];
      sheets.push({ kind: first ? "opener" : "text", number: null, header: "", lines });
      first = false;
      if (index >= section.lines.length) break;
    }
  }
  return sheets.map((sheet, index) => {
    const page = index + 1;
    const show = sheet.kind === "text";
    const recto = page % 2 === 1;
    return {
      ...sheet,
      number: show ? page : null,
      header: show && style.headers ? (recto ? book.title : author) : "",
    };
  });
}

function blank(): PrintSheet {
  return { kind: "blank", number: null, header: "", lines: [] };
}

function sectionsFor(
  book: BookExport,
  options: ManuscriptOptions,
  measure: (text: string, size: number) => number,
  width: number,
): Section[] {
  const style = interiorStyle(options.interior);
  const mark = style.sceneBreak || options.sceneBreakMark?.trim() || "#";
  const sections: Section[] = [{ title: book.title, lines: [] }];
  if (options.frontMatter && options.penName.trim()) {
    sections[0]?.lines.push({ text: `by ${options.penName.trim()}`, size: 11, align: "center" });
  }
  const add = (title: string, text: string | undefined) => {
    const body = text?.trim();
    if (!body) return;
    sections.push({
      title,
      lines: proseLines(body, style.bodySize, width, measure),
    });
  };
  add("Dedication", options.matter?.dedication);
  add("Copyright", options.matter?.copyright);
  for (const chapter of book.chapters) {
    const lines: PrintLine[] = [];
    if (chapter.synopsis.trim()) {
      lines.push(...proseLines(chapter.synopsis.trim(), style.bodySize, width, measure));
    }
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) lines.push({ text: mark, size: style.bodySize, align: "center" });
      } else if (scene.title.trim()) {
        lines.push({ text: scene.title.trim(), size: style.bodySize, align: "center" });
      }
      lines.push(...proseLines(scene.body, style.bodySize, width, measure));
    });
    sections.push({ title: options.chapterHeadings ? chapter.title : "", lines });
  }
  add("Acknowledgments", options.matter?.acknowledgments);
  add("Also by", options.matter?.alsoBy);
  add("About the author", options.matter?.about);
  return sections;
}

function proseLines(
  text: string,
  size: number,
  width: number,
  measure: (text: string, size: number) => number,
): PrintLine[] {
  const rows: PrintLine[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split(/\n{2,}/u)) {
    const flat = paragraph.replace(/\s+/g, " ").trim();
    if (!flat) continue;
    const styled = emphasisRuns(flat);
    const plain = styled.map((run) => run.text).join("");
    if (!plain.trim()) continue;
    let cursor = 0;
    for (const line of wrapProse(plain, size, width, measure)) {
      const start = cursor;
      cursor += line.length;
      rows.push({
        text: line,
        size,
        align: "left",
        role: "body",
        runs: sliceRuns(styled, start, cursor),
      });
      if (plain[cursor] === " ") cursor += 1;
    }
  }
  return rows;
}

function sliceRuns(runs: EmphasisRun[], start: number, end: number): EmphasisRun[] {
  const out: EmphasisRun[] = [];
  let cursor = 0;
  for (const run of runs) {
    const runEnd = cursor + run.text.length;
    const from = Math.max(start, cursor);
    const to = Math.min(end, runEnd);
    if (from < to) out.push({ ...run, text: run.text.slice(from - cursor, to - cursor) });
    cursor = runEnd;
    if (cursor >= end) break;
  }
  return out;
}

function wrapProse(
  text: string,
  size: number,
  width: number,
  measure: (text: string, size: number) => number,
): string[] {
  const rows: string[] = [];
  for (const paragraph of text.replace(/\r\n?/g, "\n").split(/\n{2,}/u)) {
    const words = paragraph.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (words.length === 0) continue;
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next, size) <= width) {
        line = next;
        continue;
      }
      if (line) rows.push(line);
      line = word;
      while (measure(line, size) > width && line.length > 1) {
        rows.push(line.slice(0, Math.max(1, Math.floor(line.length / 2))));
        line = line.slice(Math.max(1, Math.floor(line.length / 2)));
      }
    }
    if (line) rows.push(line);
  }
  return rows;
}
