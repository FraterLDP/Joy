import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT } from "./bookFonts";
import { interiorStyle, type InteriorStyleId } from "./interior";

/** How a book's pages look, in print and as an ebook. Sizes are in points. */
export interface BookDesign {
  bodySize: number;
  /** Line height as a share of the body size. */
  spacing: number;
  align: "justify" | "left";
  /** How a reader sees where a paragraph begins. */
  paragraphs: "indent" | "space";
  margins: "snug" | "normal" | "roomy";
  titleSize: number;
  titleAlign: "left" | "center" | "right";
  titleFace: "regular" | "italic" | "bold";
  titleCase: "typed" | "upper";
  /** How far down the page a chapter begins. */
  titleDrop: "top" | "some" | "deep";
  /** Printed above the title. Joy counts the chapters. */
  chapterNumber: "none" | "figure" | "word" | "chapter";
  titleRule: boolean;
  firstLine: "plain" | "dropcap" | "caps";
  /** Whether a chapter waits for a right-hand page, or takes the next one. */
  chapterStart: "right" | "next";
  /** `mark` prints the writer's own characters. */
  sceneBreak: "mark" | "space" | OrnamentId;
  header: "none" | "names" | "chapter";
  folio: "none" | "center" | "outside" | "top";
  contents: boolean;
}

/** Drawn, so they print in every typeface. Each fits a box 120 wide and 16 high. */
export const ORNAMENTS = [
  { id: "line", name: "Line", path: "M36 7.6H84V8.4H36Z" },
  {
    id: "diamonds",
    name: "Diamonds",
    path: "M60 3L65 8L60 13L55 8Z M42 5L45 8L42 11L39 8Z M78 5L81 8L78 11L75 8Z",
  },
  {
    id: "dots",
    name: "Dots",
    path: "M58 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z M42 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z M74 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z",
  },
  {
    id: "leaves",
    name: "Leaves",
    path: "M22 8C32 1 44 1 54 8C44 15 32 15 22 8Z M98 8C88 1 76 1 66 8C76 15 88 15 98 8Z M58 8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z",
  },
] as const;

export type OrnamentId = (typeof ORNAMENTS)[number]["id"];

export function ornamentPath(id: string): string | null {
  return ORNAMENTS.find((ornament) => ornament.id === id)?.path ?? null;
}

export function ornamentSvg(id: OrnamentId): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 16" width="120" height="16"><path d="${ornamentPath(id)}"/></svg>`;
}

export interface BookLook {
  id: string;
  name: string;
  detail: string;
  bodyFont: string;
  headingFont: string;
  design: BookDesign;
}

const NOVEL: BookDesign = {
  bodySize: 11.5,
  spacing: 1.4,
  align: "justify",
  paragraphs: "indent",
  margins: "normal",
  titleSize: 20,
  titleAlign: "center",
  titleFace: "regular",
  titleCase: "typed",
  titleDrop: "some",
  chapterNumber: "none",
  titleRule: false,
  firstLine: "dropcap",
  chapterStart: "right",
  sceneBreak: "diamonds",
  header: "names",
  folio: "center",
  contents: false,
};

/** Places to start from. Every part can be changed afterwards. */
export const BOOK_LOOKS: BookLook[] = [
  {
    id: "classic",
    name: "Classic novel",
    detail: "A drop cap, centered titles, and names at the top of the page.",
    bodyFont: "eb-garamond",
    headingFont: "eb-garamond",
    design: NOVEL,
  },
  {
    id: "literary",
    name: "Literary",
    detail: "Quiet and open. Italic titles low on the page, and no running header.",
    bodyFont: "crimson-pro",
    headingFont: "crimson-pro",
    design: {
      ...NOVEL,
      margins: "roomy",
      titleFace: "italic",
      titleSize: 22,
      titleDrop: "deep",
      firstLine: "plain",
      sceneBreak: "space",
      header: "none",
    },
  },
  {
    id: "thriller",
    name: "Page-turner",
    detail: "Bold capitals and short openings. Chapters follow on the next page.",
    bodyFont: "source-serif-4",
    headingFont: "source-sans-3",
    design: {
      ...NOVEL,
      bodySize: 10.5,
      titleFace: "bold",
      titleCase: "upper",
      titleSize: 18,
      firstLine: "caps",
      chapterStart: "next",
      sceneBreak: "line",
    },
  },
  {
    id: "storybook",
    name: "Storybook",
    detail: "Larger type with ornaments, for fantasy, fairy tales and younger readers.",
    bodyFont: "alegreya",
    headingFont: "alegreya",
    design: {
      ...NOVEL,
      bodySize: 13,
      spacing: 1.45,
      titleSize: 26,
      titleRule: true,
      sceneBreak: "leaves",
    },
  },
  {
    id: "modern",
    name: "Modern nonfiction",
    detail: "Titles on the left, a contents page, and the chapter at the top of the page.",
    bodyFont: "source-serif-4",
    headingFont: "source-sans-3",
    design: {
      ...NOVEL,
      bodySize: 10.5,
      spacing: 1.5,
      titleAlign: "left",
      titleFace: "bold",
      titleSize: 24,
      firstLine: "plain",
      sceneBreak: "dots",
      header: "chapter",
      folio: "outside",
      contents: true,
    },
  },
  {
    id: "large",
    name: "Large print",
    detail: "16 point type with an even left edge, for readers with low vision.",
    bodyFont: "literata",
    headingFont: "source-sans-3",
    design: {
      ...NOVEL,
      bodySize: 16,
      spacing: 1.45,
      align: "left",
      margins: "snug",
      titleFace: "bold",
      titleSize: 24,
      titleDrop: "top",
      firstLine: "plain",
      sceneBreak: "mark",
      header: "none",
    },
  },
];

/** What the four older page styles look like as a design, so saved books keep their pages. */
export function designFromInterior(id: InteriorStyleId | "" | undefined): BookDesign {
  const style = interiorStyle(id);
  return {
    ...NOVEL,
    bodySize: style.bodySize,
    spacing: style.leading / style.bodySize,
    titleSize: style.titleSize,
    titleDrop: "top",
    firstLine: "plain",
    sceneBreak: "mark",
    header: style.headers ? "names" : "none",
  };
}

const CHOICES = {
  align: ["justify", "left"],
  paragraphs: ["indent", "space"],
  margins: ["snug", "normal", "roomy"],
  titleAlign: ["left", "center", "right"],
  titleFace: ["regular", "italic", "bold"],
  titleCase: ["typed", "upper"],
  titleDrop: ["top", "some", "deep"],
  chapterNumber: ["none", "figure", "word", "chapter"],
  firstLine: ["plain", "dropcap", "caps"],
  chapterStart: ["right", "next"],
  sceneBreak: ["mark", "space", ...ORNAMENTS.map((ornament) => ornament.id)],
  header: ["none", "names", "chapter"],
  folio: ["none", "center", "outside", "top"],
} as const;

export const DESIGN_SIZES = {
  bodySize: { min: 8, max: 20 },
  spacing: { min: 1.1, max: 2 },
  titleSize: { min: 10, max: 48 },
} as const;

/** Reads a saved design. A part that is missing or unknown takes the classic look's value. */
export function readDesign(value: unknown): BookDesign | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const next: Record<string, unknown> = { ...NOVEL };
  for (const [key, allowed] of Object.entries(CHOICES)) {
    if ((allowed as readonly unknown[]).includes(raw[key])) next[key] = raw[key];
  }
  for (const [key, { min, max }] of Object.entries(DESIGN_SIZES)) {
    const size = raw[key];
    if (typeof size === "number" && Number.isFinite(size)) {
      next[key] = Math.min(max, Math.max(min, size));
    }
  }
  for (const key of ["titleRule", "contents"]) {
    if (typeof raw[key] === "boolean") next[key] = raw[key];
  }
  return next as unknown as BookDesign;
}

/** The look a book still matches in every part, if there is one. */
export function matchingLook(
  design: BookDesign | undefined,
  bodyFont: string,
  headingFont: string,
): BookLook | null {
  if (!design) return null;
  const body = bodyFont || DEFAULT_BODY_FONT;
  const heading = headingFont || DEFAULT_HEADING_FONT;
  return (
    BOOK_LOOKS.find(
      (look) =>
        look.bodyFont === body &&
        look.headingFont === heading &&
        (Object.keys(look.design) as (keyof BookDesign)[]).every(
          (key) => look.design[key] === design[key],
        ),
    ) ?? null
  );
}

const ONES =
  "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(
    " ",
  );
const TENS = "Zero Ten Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ");

export function numberWord(value: number): string {
  if (value < 20) return ONES[value] ?? String(value);
  if (value > 99) return String(value);
  const ones = value % 10;
  return `${TENS[Math.floor(value / 10)]}${ones ? `-${ONES[ones]!.toLowerCase()}` : ""}`;
}

/** A title that only counts, such as "Chapter 4" or "Twelve". */
function onlyCounts(title: string, number: number): boolean {
  const bare = title
    .trim()
    .toLowerCase()
    .replace(/^chapter\s+/u, "")
    .replace(/[\s.:]+$/u, "");
  return bare === String(number) || bare === numberWord(number).toLowerCase();
}

const UNCOUNTED =
  /^(?:prologue|epilogue|interlude|foreword|preface|introduction|afterword|appendix)\b/iu;

/** The number each chapter carries. A prologue and its like have none, and are not counted. */
export function countChapters(titles: string[]): (number | null)[] {
  let count = 0;
  return titles.map((title) => (UNCOUNTED.test(title.trim()) ? null : (count += 1)));
}

/** The number and the title over a chapter. A title that only counts is not printed twice. */
export function chapterHeading(
  design: BookDesign,
  title: string,
  number: number | null,
): { number: string; title: string } {
  if (design.chapterNumber === "none" || number === null) return { number: "", title };
  const label = {
    figure: String(number),
    word: numberWord(number),
    chapter: `Chapter ${numberWord(number)}`,
  }[design.chapterNumber];
  return { number: label, title: onlyCounts(title, number) ? "" : title };
}

/** The letter a drop cap enlarges, with an opening quotation mark in front of it if there is one. */
export function dropCapOf(text: string): string {
  return /^["“‘']?\p{L}/u.exec(text)?.[0] ?? "";
}

/** How much of a paragraph the opening capitals cover: its first four words. */
export function leadLength(text: string): number {
  return /^\S+(?:[^\S\n]+\S+){0,3}/u.exec(text)?.[0].length ?? 0;
}
