import { readProse, runsText, sliceRuns, type ProseRun } from "./manuscriptText";
import type { ManuscriptOptions } from "./exportBook";
import { interiorStyle } from "./interior";
import { printedSize, type Pictures } from "./pictures";
import type { BookExport } from "./types";

/**
 * Inside (gutter) margin from KDP's published table, "Margins and alignment",
 * help topic G201857950 (Paperback Manuscript Formatting Guide, read 15 Dec 2026).
 * The page is kdp.amazon.com/en_US/help/topic/G201857950#margin.
 *
 * 24–150 pages 0.375", 151–300 0.5", 301–500 0.625", 501–700 0.75", 701–828 0.875".
 * A file shorter than KDP's 24-page minimum uses the first band.
 * Outside margins on that same table: at least 0.25" with no bleed, at least 0.375" with bleed.
 * A page at the minimum looks cramped, so Joy adds 0.25" of white on every side.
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
/** White on every side beyond what the printer asks for. */
const AIR = 0.25;

export interface PrintBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PrintLine {
  text: string;
  /** A picture, in points. It fills this line and the empty ones after it. */
  picture?: { src: string; width: number; height: number; rows: number };
  size: number;
  align: "left" | "center";
  /** Chapter titles use the heading face. Body lines use the body face. */
  role?: "heading" | "body";
  runs?: ProseRun[];
  /** Space kept clear on the left and the right, in points. */
  inset?: number;
  insetRight?: number;
  /** Spread the words to both margins. Never set on a paragraph's last line. */
  justify?: boolean;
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

/** What a picture needs to know about the page it lands on. */
interface Frame {
  pictures: Pictures;
  leading: number;
  /** The most lines one picture may take. */
  most: number;
}

interface Section {
  title: string;
  lines: PrintLine[];
}

export function layoutPrint(
  book: BookExport,
  options: ManuscriptOptions,
  measure: Measure,
): PrintLayout {
  const trim = trimInches(options);
  const bleed = options.print?.bleed === true;
  let gutter = gutterInches(24) + AIR;
  let sheets = paginate(book, options, measure, trim, bleed, gutter);
  for (let pass = 0; pass < 4; pass += 1) {
    const next = gutterInches(sheets.length) + AIR;
    if (next === gutter) break;
    gutter = next;
    sheets = paginate(book, options, measure, trim, bleed, gutter);
  }
  const bleedIn = bleed ? 0.125 : 0;
  const outsideIn = (bleed ? 0.375 : 0.25) + AIR;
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
  measure: Measure,
  trim: { width: number; height: number },
  bleed: boolean,
  gutter: number,
): PrintSheet[] {
  const bleedIn = bleed ? 0.125 : 0;
  const outsideIn = (bleed ? 0.375 : 0.25) + AIR;
  const sample = boxFor(trim, bleedIn, gutter, outsideIn, true);
  const width = Math.max(36, sample.right - sample.left);
  const style = interiorStyle(options.interior);
  const most = Math.floor((sample.top - sample.bottom - 28) / style.leading) - 1;
  const frame: Frame = { pictures: book.pictures ?? {}, leading: style.leading, most };
  const sections = sectionsFor(book, options, measure, width, frame);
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
      const titles: PrintLine[] =
        first && section.title
          ? wrapRuns(
              [{ text: section.title, bold: false, italic: false }],
              style.titleSize,
              width,
              width,
              measure,
            ).map((row) => ({
              text: row.text,
              size: style.titleSize,
              align: "center",
              role: "heading",
            }))
          : [];
      const room = (first ? openerHeight : followHeight) / style.leading;
      const budget = Math.max(first ? 0 : 1, Math.floor(room) - titles.length - (first ? 1 : 0));
      let end = index;
      while (end < section.lines.length && end - index < budget) {
        const rows = section.lines[end]?.picture?.rows ?? 1;
        // A picture that does not fit in what is left goes to the next page whole.
        if (end - index + rows > budget && (first || end > index)) break;
        end += rows;
      }
      const slice = section.lines.slice(index, end);
      index += slice.length;
      const lines = [...titles, ...slice];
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
  measure: Measure,
  width: number,
  frame: Frame,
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
      lines: proseLines(body, style.bodySize, width, measure, mark, frame),
    });
  };
  add("Dedication", options.matter?.dedication);
  add("Copyright", options.matter?.copyright);
  for (const chapter of book.chapters) {
    const space: PrintLine = { text: "", size: style.bodySize, align: "left" };
    const lines: PrintLine[] = options.chapterHeadings ? [space, space] : [];
    if (options.synopses && chapter.synopsis.trim()) {
      lines.push(
        ...proseLines(chapter.synopsis.trim(), style.bodySize, width, measure, mark, frame),
      );
    }
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) lines.push({ text: mark, size: style.bodySize, align: "center" });
      } else if (scene.title.trim()) {
        lines.push({ text: scene.title.trim(), size: style.bodySize, align: "center" });
      }
      lines.push(...proseLines(scene.body, style.bodySize, width, measure, mark, frame));
    });
    sections.push({ title: options.chapterHeadings ? chapter.title : "", lines });
  }
  add("Acknowledgments", options.matter?.acknowledgments);
  add("Also by", options.matter?.alsoBy);
  add("About the author", options.matter?.about);
  return sections;
}

/**
 * Book paragraphs: the first after an opening or a break starts at the margin,
 * and every other one is indented so the reader can see where it begins.
 */
function proseLines(
  text: string,
  size: number,
  width: number,
  measure: Measure,
  mark: string,
  frame: Frame,
): PrintLine[] {
  const rows: PrintLine[] = [];
  let opening = true;
  let quoting = false;
  const gap = () => {
    if (rows.length > 0) rows.push({ text: "", size, align: "left", role: "body" });
  };
  for (const block of readProse(text)) {
    if (quoting !== (block.kind === "quote")) {
      quoting = !quoting;
      gap();
      if (!quoting) opening = true;
    }
    if (block.kind === "rule") {
      rows.push({ text: mark, size, align: "center" });
      opening = true;
      continue;
    }
    const plain = { bold: false, italic: false };
    if (block.image) {
      const picture = frame.pictures[block.image.src];
      if (!picture) {
        rows.push({ text: `[Picture: ${block.image.alt || "missing"}]`, size, align: "center" });
        continue;
      }
      const { leading } = frame;
      const fit = printedSize(picture, width / IN, ((frame.most - 1) * leading) / IN);
      const height = fit.height * IN;
      const taken = Math.min(frame.most, Math.ceil(height / leading) + 1);
      const spot = { src: block.image.src, width: fit.width * IN, height, rows: taken };
      rows.push({ text: "", size, align: "center", picture: spot });
      for (let row = 1; row < taken; row += 1) rows.push({ text: "", size, align: "left" });
      opening = true;
      continue;
    }
    const runs = block.marker
      ? [{ text: `${block.marker} `, ...plain }, ...block.runs]
      : block.runs;
    if (block.kind === "heading") {
      gap();
      for (const row of wrapRuns(runs, size, width, width, measure)) {
        rows.push({ ...row, size, align: "center", role: "body", justify: false });
      }
      gap();
      opening = true;
      continue;
    }
    const inset = block.kind === "quote" || block.kind === "item" ? size * 1.5 : 0;
    const insetRight = block.kind === "quote" ? inset : 0;
    const indent = block.kind === "item" || opening ? 0 : size * 1.5;
    const room = Math.max(size * 3, width - inset - insetRight);
    wrapRuns(runs, size, room - indent, room, measure).forEach((row, index) => {
      rows.push({
        ...row,
        size,
        align: "left",
        role: "body",
        inset: inset + (index === 0 ? indent : 0),
        insetRight,
      });
    });
    opening = false;
  }
  return rows;
}

type Measure = (text: string, size: number, run?: ProseRun) => number;

/** Breaks styled text into lines. The first line can be narrower than the rest. */
function wrapRuns(
  source: ProseRun[],
  size: number,
  firstWidth: number,
  width: number,
  measure: Measure,
): { text: string; runs: ProseRun[]; justify: boolean }[] {
  const rows: { text: string; runs: ProseRun[]; justify: boolean }[] = [];
  const runs = source.map((run) => ({ ...run, text: run.text.replace(/[^\S\n\u00a0]+/gu, " ") }));
  const text = runsText(runs);
  const wide = (from: number, to: number) =>
    sliceRuns(runs, from, to).reduce((sum, run) => sum + measure(run.text, size, run), 0);
  const push = (from: number, to: number, justify: boolean) => {
    let end = to;
    while (end > from && text[end - 1] === " ") end -= 1;
    if (end > from) {
      rows.push({ text: text.slice(from, end), runs: sliceRuns(runs, from, end), justify });
    }
  };
  let base = 0;
  for (const line of text.split("\n")) {
    const stop = base + line.length;
    let from = base;
    while (text[from] === " " && from < stop) from += 1;
    let end = from;
    let used = 0;
    let at = from;
    while (at < stop) {
      let next = at;
      while (next < stop && text[next] !== " ") next += 1;
      const room = rows.length === 0 ? firstWidth : width;
      const word = wide(at, next);
      const space = at > end ? wide(end, at) : 0;
      if (end > from && used + space + word > room) {
        push(from, end, true);
        from = at;
        used = 0;
        end = at;
        continue;
      }
      if (word > room && next - at > 1) {
        // One word wider than the page: cut it rather than run off the edge.
        let cut = next - 1;
        while (cut > at + 1 && wide(at, cut) > room) cut -= 1;
        push(at, cut, false);
        at = cut;
        from = cut;
        end = cut;
        used = 0;
        continue;
      }
      used += space + word;
      end = next;
      at = next;
      while (at < stop && text[at] === " ") at += 1;
    }
    push(from, end, false);
    base = stop + 1;
  }
  return rows;
}
