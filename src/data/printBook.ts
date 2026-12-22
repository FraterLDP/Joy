import {
  chapterHeading,
  countChapters,
  designFromInterior,
  dropCapOf,
  leadLength,
  type BookDesign,
} from "./bookDesign";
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
/** White on every side beyond what the printer asks for, in inches. */
const AIR = { snug: 0.125, normal: 0.25, roomy: 0.4 } as const;
/** Kept clear for a line above or below the text, in points. */
const BAND = 24;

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
  align: "left" | "center" | "right";
  /** Titles use the heading face. Body lines use the body face. */
  role?: "heading" | "body";
  runs?: ProseRun[];
  /** Space kept clear on the left and the right, in points. */
  inset?: number;
  insetRight?: number;
  /** Spread the words to both margins. Never set on a paragraph's last line. */
  justify?: boolean;
  /** A drawn scene break or title rule, in place of text. */
  ornament?: string;
  /** The large first letter of a chapter. It hangs over this line and the next ones. */
  drop?: { text: string; size: number; rows: number; run: ProseRun };
  /** A page number at the right edge, on the contents page. */
  end?: string;
  /** The section a contents line points at. */
  target?: number;
  /** Lines of one paragraph share a number, so a page break can leave two together. */
  paragraph?: number;
  /** A scene break that is only white space. It gets a mark when a page break would hide it. */
  silent?: boolean;
  /** Never the last line on a page, because it belongs to what follows. */
  keep?: boolean;
}

export interface PrintSheet {
  kind: "blank" | "opener" | "text";
  /** The part of the book this page is in. Null on a blank. */
  part: "title" | "front" | "chapter" | "back" | null;
  /** Its section's title, for finding a page. */
  title: string;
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
  leading: number;
  /** From the top of the box to the first line of text, in points. */
  firstLine: number;
  sheets: PrintSheet[];
}

interface Section {
  part: "title" | "front" | "chapter" | "back";
  title: string;
  start: "right" | "next";
  /** Lines above the text: the number and the title. */
  head: PrintLine[];
  lines: PrintLine[];
  /** Pushed to the foot of its page, as a copyright notice is. */
  low?: boolean;
}

/** The design a print or an ebook uses. An older book has only one of the four page styles. */
export function designFor(options: ManuscriptOptions): BookDesign {
  return options.design ?? designFromInterior(options.interior);
}

/** The characters between scenes when the design prints the writer's own. */
export function markFor(options: ManuscriptOptions): string {
  const older = options.design ? "" : interiorStyle(options.interior).sceneBreak;
  return older || options.sceneBreakMark?.trim() || "#";
}

/** Everything about the page that the text has to fit. */
interface Page {
  design: BookDesign;
  leading: number;
  width: number;
  /** Lines of text on every page, so the last line of facing pages is level. */
  rows: number;
  mark: string;
  pictures: Pictures;
  measure: Measure;
}

export function layoutPrint(
  book: BookExport,
  options: ManuscriptOptions,
  measure: Measure,
): PrintLayout {
  const design = designFor(options);
  const air = AIR[design.margins];
  const trim = trimInches(options);
  const bleedIn = options.print?.bleed === true ? 0.125 : 0;
  const outsideIn = (bleedIn ? 0.375 : 0.25) + air;
  const leading = design.bodySize * design.spacing;
  const top = design.header !== "none" || design.folio === "top" ? BAND : 0;
  const bottom = design.folio === "center" || design.folio === "outside" ? BAND : 0;
  const pagesFor = (gutter: number) => {
    const box = boxFor(trim, bleedIn, gutter, outsideIn, true);
    return paginate(book, options, {
      design,
      leading,
      width: Math.max(36, box.right - box.left),
      // The rounding error of a height that divides evenly must not cost a line.
      rows: Math.max(4, Math.floor((box.top - box.bottom - top - bottom) / leading + 1e-6)),
      mark: markFor(options),
      pictures: book.pictures ?? {},
      measure,
    });
  };
  let gutter = gutterInches(24) + air;
  let sheets = pagesFor(gutter);
  for (let pass = 0; pass < 4; pass += 1) {
    const next = gutterInches(sheets.length) + air;
    // A narrower page can only add pages, so a book on the edge of a band keeps the wider margin.
    if (next <= gutter) break;
    gutter = next;
    sheets = pagesFor(gutter);
  }
  return {
    pageWidth: (trim.width + bleedIn) * IN,
    pageHeight: (trim.height + bleedIn * 2) * IN,
    recto: boxFor(trim, bleedIn, gutter, outsideIn, true),
    verso: boxFor(trim, bleedIn, gutter, outsideIn, false),
    gutterIn: gutter,
    outsideIn,
    bleedIn,
    leading,
    firstLine: top + leading * 0.78,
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

const BLANK: PrintSheet = {
  kind: "blank",
  part: null,
  title: "",
  number: null,
  header: "",
  lines: [],
};

function paginate(book: BookExport, options: ManuscriptOptions, page: Page): PrintSheet[] {
  const { design, rows } = page;
  const sections = sectionsFor(book, options, page);
  const sheets: PrintSheet[] = [];
  const starts: number[] = [];
  for (const section of sections) {
    if (section.start === "right" && sheets.length % 2 === 1) sheets.push(BLANK);
    starts.push(sheets.length + 1);
    const { part, title } = section;
    let index = 0;
    let first = true;
    while (first || index < section.lines.length) {
      const head = first ? section.head : [];
      const end = pageEnd(section.lines, index, Math.max(first ? 0 : 1, rows - head.length));
      const slice = section.lines.slice(index, end).map((line, at, all) =>
        // White space at the edge of a page does not read as a break.
        line.silent && (at === 0 || at === all.length - 1)
          ? { ...line, text: "* * *", silent: false }
          : line,
      );
      const low = section.low && first && end === section.lines.length;
      const lead: PrintLine[] = low
        ? Array.from({ length: rows - slice.length }, () => ({ ...GAP }))
        : head;
      const lines = [...lead, ...slice];
      sheets.push({
        kind: first ? "opener" : "text",
        part,
        title,
        number: null,
        header: "",
        lines,
      });
      first = false;
      index = end;
      // The gap between two paragraphs is not carried over to a new page.
      while (section.lines[index]?.paragraph === GAP.paragraph) index += 1;
    }
  }
  const author = options.penName.trim() || book.title;
  return sheets.map((sheet, index) => {
    const number = index + 1;
    const show = sheet.kind === "text";
    const recto = number % 2 === 1;
    const header = {
      none: "",
      names: recto ? book.title : author,
      chapter: recto ? sheet.title : book.title,
    }[design.header];
    return {
      ...sheet,
      lines: sheet.lines.map((line) =>
        line.target === undefined ? line : { ...line, end: String(starts[line.target]) },
      ),
      number: show && design.folio !== "none" ? number : null,
      header: show ? header : "",
    };
  });
}

/** An empty line that only separates. It is dropped at the top of a page. */
const GAP = { text: "", size: 1, align: "left", paragraph: -1 } as const satisfies PrintLine;

/**
 * Where a page stops. A paragraph never leaves its first line behind at the foot of a page or its
 * last line alone at the top of one, and a heading or a break stays with what follows it.
 */
function pageEnd(lines: PrintLine[], from: number, budget: number): number {
  let end = from;
  while (end < lines.length && end - from < budget) {
    const taken = lines[end]?.picture?.rows ?? 1;
    // A picture that does not fit in what is left goes to the next page whole.
    if (end - from + taken > budget && end > from) return end;
    end += taken;
  }
  if (end >= lines.length) return lines.length;
  const same = (one: number, two: number) => {
    const paragraph = lines[one]?.paragraph;
    return paragraph !== undefined && paragraph >= 0 && paragraph === lines[two]?.paragraph;
  };
  const natural = end;
  for (let moved = 0; moved < 6 && end - from > 2; moved += 1) {
    const inside = same(end - 1, end);
    const orphan = inside && !same(end - 2, end - 1);
    const widow = inside && !same(end, end + 1);
    if (!orphan && !widow && !lines[end - 1]?.keep) return end;
    end -= 1;
  }
  return end - from > 2 ? end : natural;
}

function sectionsFor(book: BookExport, options: ManuscriptOptions, page: Page): Section[] {
  const { design } = page;
  const sections: Section[] = [titlePage(book.title, options, page)];
  const plain = (
    title: string,
    text: string | undefined,
    part: "front" | "back",
    more: Partial<Section> & { shown?: boolean; centered?: boolean; small?: boolean } = {},
  ) => {
    const body = text?.trim();
    if (!body) return;
    const { shown = true, centered = false, small = false, ...rest } = more;
    const size = small ? Math.max(8, design.bodySize * 0.8) : design.bodySize;
    const lines = proseLines(body, size, { ...page, design: { ...design, align: "left" } }).map(
      (line): PrintLine => (centered ? { ...line, align: "center", inset: 0 } : line),
    );
    sections.push({
      part,
      title,
      start: "right",
      head: shown ? headingLines("", title, page) : [],
      lines,
      ...rest,
    });
  };
  // The order and shape printers expect: the notice behind the title page, then the dedication.
  plain("Copyright", options.matter?.copyright, "front", {
    shown: false,
    start: "next",
    small: true,
    low: true,
  });
  plain("Dedication", options.matter?.dedication, "front", {
    shown: false,
    centered: true,
    head: dropRows(0.3, page),
  });
  const contentsAt = sections.length;
  const numbers = countChapters(book.chapters.map((chapter) => chapter.title));
  const listed: { label: string; target: number }[] = [];
  book.chapters.forEach((chapter, at) => {
    const heading = options.chapterHeadings
      ? chapterHeading(design, chapter.title, numbers[at] ?? null)
      : { number: "", title: "" };
    const lines: PrintLine[] = [];
    if (options.synopses && chapter.synopsis.trim()) {
      lines.push(...proseLines(chapter.synopsis.trim(), design.bodySize, page), { ...GAP });
    }
    let opening = design.firstLine !== "plain";
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) lines.push(...breakLines(page));
      } else if (scene.title.trim()) {
        const text = scene.title.trim();
        if (lines.length) lines.push({ ...GAP });
        lines.push({ text, size: design.bodySize, align: "center", keep: true });
      }
      lines.push(...proseLines(scene.body, design.bodySize, page, opening));
      if (scene.body.trim()) opening = false;
    });
    const title = [heading.number, heading.title].filter(Boolean).join(". ") || chapter.title;
    listed.push({ label: title, target: sections.length });
    sections.push({
      part: "chapter",
      title: chapter.title || title,
      start: design.chapterStart,
      head: headingLines(heading.number, heading.title, page),
      lines,
    });
  });
  plain("Notes", options.notes, "back", { small: true });
  plain("Acknowledgments", options.matter?.acknowledgments, "back");
  plain("Also by", options.matter?.alsoBy, "back");
  plain("About the author", options.matter?.about, "back");
  if (design.contents && listed.length > 0) {
    const later = sections.slice(contentsAt + listed.length).map(({ title }, index) => ({
      label: title,
      target: contentsAt + listed.length + index,
    }));
    const lines = [...listed, ...later].flatMap(({ label, target }) => {
      const room = page.width - design.bodySize * 4;
      const rows = wrapRuns(plainRun(label), design.bodySize, () => room, page.measure);
      return rows.map((row, index): PrintLine => ({
        text: row.text,
        size: design.bodySize,
        align: "left",
        // The contents page is put in front of the chapters, which moves them along by one.
        ...(index === rows.length - 1 ? { target: target + 1 } : { keep: true }),
      }));
    });
    sections.splice(contentsAt, 0, {
      part: "front",
      title: "Contents",
      start: "right",
      head: headingLines("", "Contents", page),
      lines,
    });
  }
  return sections;
}

function plainRun(text: string): ProseRun[] {
  return [{ text, bold: false, italic: false }];
}

function dropRows(share: number, page: Page): PrintLine[] {
  return Array.from({ length: Math.round(page.rows * share) }, () => ({ ...GAP }));
}

function titlePage(title: string, options: ManuscriptOptions, page: Page): Section {
  const { design } = page;
  const size = Math.min(40, design.titleSize * 1.5);
  const head = [
    ...dropRows(0.25, page),
    ...titleRows(title, size, { ...design, titleAlign: "center" }, page),
  ];
  const lines: PrintLine[] = [];
  if (options.frontMatter && options.penName.trim()) {
    lines.push(
      { ...GAP, paragraph: 0 },
      {
        text: `by ${options.penName.trim()}`,
        size: Math.max(11, design.titleSize * 0.7),
        align: "center",
        role: "heading",
      },
    );
  }
  return { part: "title", title, start: "right", head, lines };
}

/** A title in its own size, on the same line grid as the text. */
function titleRows(text: string, size: number, design: BookDesign, page: Page): PrintLine[] {
  const run: ProseRun = {
    text: design.titleCase === "upper" ? text.toUpperCase() : text,
    bold: design.titleFace === "bold",
    italic: design.titleFace === "italic",
  };
  const measure: Measure = (word, points, style) => page.measure(word, points, style, true);
  const tall = Math.max(1, Math.ceil((size * 1.2) / page.leading));
  return wrapRuns([run], size, () => page.width, measure).flatMap((row) => [
    ...Array.from({ length: tall - 1 }, () => ({ ...GAP })),
    {
      text: row.text,
      runs: row.runs,
      size,
      align: design.titleAlign,
      role: "heading" as const,
      keep: true,
    },
  ]);
}

function headingLines(number: string, title: string, page: Page): PrintLine[] {
  const { design } = page;
  if (!number && !title.trim()) return [];
  const small = title.trim() ? Math.max(9, design.titleSize * 0.62) : design.titleSize;
  const words = [
    ...(number ? titleRows(number, small, { ...design, titleFace: "regular" }, page) : []),
    ...(title.trim() ? titleRows(title.trim(), design.titleSize, design, page) : []),
  ];
  if (design.titleRule) {
    words.push({ ...GAP }, { ...GAP, ornament: "line", align: design.titleAlign });
  }
  words.push({ ...GAP }, { ...GAP });
  const share = { top: 0, some: 0.14, deep: 0.3 }[design.titleDrop];
  // A long title on a small page keeps room for a few lines of the chapter under it.
  const room = Math.max(0, page.rows - words.length - 5);
  return [...dropRows(share, page).slice(0, room), ...words].slice(0, Math.max(1, page.rows - 4));
}

function breakLines(page: Page): PrintLine[] {
  const { sceneBreak, bodySize } = page.design;
  const line = { size: bodySize, align: "center" } as const;
  if (sceneBreak === "space") return [{ ...line, text: "", silent: true }];
  const middle: PrintLine =
    sceneBreak === "mark"
      ? { ...line, text: page.mark, keep: true }
      : { ...line, text: "", ornament: sceneBreak, keep: true };
  return [{ ...GAP, keep: true }, middle, { ...GAP, keep: true }];
}

let paragraphs = 0;

/**
 * Book paragraphs: the first after an opening or a break starts at the margin,
 * and every other one is indented so the reader can see where it begins.
 */
function proseLines(text: string, size: number, page: Page, opens = false): PrintLine[] {
  const { design, width, measure, leading } = page;
  const rows: PrintLine[] = [];
  let opening = true;
  let quoting = false;
  let first = opens;
  const gap = () => {
    if (rows.length > 0 && rows.at(-1)?.paragraph !== GAP.paragraph) rows.push({ ...GAP });
  };
  for (const block of readProse(text)) {
    if (quoting !== (block.kind === "quote")) {
      quoting = !quoting;
      gap();
      if (!quoting) opening = true;
    }
    if (block.kind === "rule") {
      rows.push(...breakLines(page));
      opening = true;
      continue;
    }
    if (block.image) {
      const picture = page.pictures[block.image.src];
      if (!picture) {
        rows.push({ text: `[Picture: ${block.image.alt || "missing"}]`, size, align: "center" });
        continue;
      }
      const most = page.rows - 1;
      const fit = printedSize(picture, width / IN, ((most - 1) * leading) / IN);
      const height = fit.height * IN;
      const taken = Math.min(most, Math.ceil(height / leading) + 1);
      const spot = { src: block.image.src, width: fit.width * IN, height, rows: taken };
      rows.push({ text: "", size, align: "center", picture: spot });
      for (let row = 1; row < taken; row += 1) rows.push({ text: "", size, align: "left" });
      opening = true;
      continue;
    }
    const runs = block.marker ? [...plainRun(`${block.marker} `), ...block.runs] : block.runs;
    paragraphs += 1;
    const paragraph = paragraphs;
    if (block.kind === "heading") {
      gap();
      for (const row of wrapRuns(runs, size, () => width, measure)) {
        rows.push({ ...row, size, align: "center", role: "body", justify: false, keep: true });
      }
      gap();
      opening = true;
      continue;
    }
    const inset = block.kind === "quote" || block.kind === "item" ? size * 1.5 : 0;
    const insetRight = block.kind === "quote" ? inset : 0;
    const spaced = design.paragraphs === "space" && block.kind === "paragraph";
    if (spaced) gap();
    const indent = block.kind === "item" || opening || spaced ? 0 : size * 1.5;
    const room = Math.max(size * 3, width - inset - insetRight);
    const special = first && block.kind === "paragraph" && runs.length > 0;
    const made =
      (special && design.firstLine === "dropcap" && dropCapRows(runs, size, room, page)) || null;
    const lead = special && design.firstLine === "caps" ? capitals(runs) : runs;
    const lines =
      made ??
      wrapRuns(lead, size, (row) => (row === 0 ? room - indent : room), measure).map(
        (row, index): PrintLine => ({
          ...row,
          size,
          align: "left",
          inset: inset + (index === 0 ? indent : 0),
          insetRight,
        }),
      );
    for (const line of lines) {
      const justify = line.justify === true && design.align === "justify";
      rows.push({ ...line, role: "body", justify, paragraph });
    }
    first = false;
    opening = false;
  }
  return rows;
}

/** The first words of a chapter in capitals. */
function capitals(runs: ProseRun[]): ProseRun[] {
  const text = runsText(runs);
  const lead = leadLength(text);
  return [
    ...sliceRuns(runs, 0, lead).map((run) => ({ ...run, text: run.text.toUpperCase() })),
    ...sliceRuns(runs, lead, text.length),
  ];
}

const DROP_ROWS = 3;

/** A paragraph that begins with a letter three lines high. Null when it is too short for one. */
function dropCapRows(runs: ProseRun[], size: number, room: number, page: Page): PrintLine[] | null {
  const text = runsText(runs);
  const letter = dropCapOf(text);
  if (!letter) return null;
  // Capitals are about 0.68 of the type size, so the letter meets the top of the first line.
  const tall = ((DROP_ROWS - 1) * page.leading + size * 0.62) / 0.68;
  const run = { ...sliceRuns(runs, 0, letter.length)[0]!, text: letter };
  const clear = page.measure(letter, tall, run) + size * 0.25;
  if (clear > room / 2) return null;
  const rows = wrapRuns(
    sliceRuns(runs, letter.length, text.length),
    size,
    (row) => (row < DROP_ROWS ? room - clear : room),
    page.measure,
  );
  if (rows.length < DROP_ROWS) return null;
  return rows.map((row, index): PrintLine => ({
    ...row,
    size,
    align: "left",
    inset: index < DROP_ROWS ? clear : 0,
    ...(index === 0 ? { drop: { text: letter, size: tall, rows: DROP_ROWS, run } } : {}),
    ...(index < DROP_ROWS - 1 ? { keep: true } : {}),
  }));
}

/** Width of text in points. `heading` measures in the heading face. */
type Measure = (text: string, size: number, run?: ProseRun, heading?: boolean) => number;

/** Breaks styled text into lines. Each line can have its own width. */
function wrapRuns(
  source: ProseRun[],
  size: number,
  widthOf: (row: number) => number,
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
      const room = widthOf(rows.length);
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
