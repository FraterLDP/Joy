import fontkit from "@pdf-lib/fontkit";
import {
  degrees,
  PDFDocument,
  rgb,
  popGraphicsState,
  pushGraphicsState,
  setLineWidth,
  setTextRenderingMode,
  TextRenderingMode,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import manuscriptFont from "@/assets/DejaVuSansMono.woff?inline";
import {
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  Document,
  FootnoteReferenceRun,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  TextRun,
} from "docx";
import { bookFontData, bookFontPackage, type BookFontFace } from "./bookFonts";
import { matterFrom, type BookCompile } from "./compile";
import {
  chapterHeading,
  countChapters,
  dropCapOf,
  leadLength,
  ornamentPath,
  ornamentSvg,
  type BookDesign,
  type OrnamentId,
} from "./bookDesign";
import {
  designFor,
  layoutPrint,
  markFor,
  type PrintBox,
  type PrintLayout,
  type PrintLine,
} from "./printBook";
import { pictureMime, printedSize, type Picture, type Pictures } from "./pictures";
import { plainProse, readProse, runsText, sliceRuns, type ProseRun } from "./manuscriptText";
import { notesPage, numberNotes } from "./sourceNotes";
import type { BookExport, MarginNote } from "./types";

export interface MatterPages {
  dedication: string;
  copyright: string;
  acknowledgments: string;
  about: string;
  /** Optional. Omitted from the file when empty. */
  alsoBy?: string;
}

export interface ManuscriptOptions {
  penName: string;
  /** Script only: lines on the title page, and whether the names of the acts are printed. */
  contact?: string;
  acts?: boolean;
  sceneBreaks: boolean;
  chapterHeadings: boolean;
  frontMatter: boolean;
  /** Print each chapter's synopsis above its scenes. Omitted means no. */
  synopses?: boolean;
  /** Word only: margin notes go along as comments. Omitted means no. */
  noteComments?: boolean;
  /** Omitted means the existing US Letter page. `trade` is 6 by 9 inches. */
  page?: "letter" | "trade";
  /** Mark between scenes when scene breaks are on. Omitted means "#". */
  sceneBreakMark?: string;
  matter?: Partial<MatterPages>;
  /** The numbered notes, set by the export itself. */
  notes?: string;
  /**
   * When set, PDF uses a print-ready page instead of the plain manuscript page.
   * Other formats ignore it.
   */
  print?: {
    trim: "5x8" | "5.25x8" | "5.5x8.5" | "6x9" | "custom";
    widthIn?: number;
    heightIn?: number;
    bleed?: boolean;
  };
  /** Plain interior for the EPUB and the print PDF. Omitted means Plain. */
  interior?: "plain" | "novel" | "compact" | "large";
  /** The whole look of the pages. Takes the place of `interior`. */
  design?: BookDesign;
  /**
   * Body face for the print PDF and the EPUB. Omitted means Literata.
   * The manuscript page (no trim) stays the monospace proof face.
   */
  bodyFont?: string;
  /** Chapter titles, running headers, and page numbers. Omitted means Source Sans 3. */
  headingFont?: string;
}

export const defaultManuscript: ManuscriptOptions = {
  penName: "",
  sceneBreaks: false,
  chapterHeadings: true,
  frontMatter: false,
};

export type CompilePresetId = "submission" | "ebook" | "print";

export interface CompilePreset {
  id: CompilePresetId;
  name: string;
  detail: string;
  sceneBreaks: boolean;
  chapterHeadings: boolean;
  frontMatter: boolean;
  page: "letter" | "trade";
  sceneBreakMark: string;
}

/** Local compile shapes. Wording is Joy's, not a publisher's form. */
export const COMPILE_PRESETS: CompilePreset[] = [
  {
    id: "submission",
    name: "Standard manuscript",
    detail: "A title page, chapter headings, a hash between scenes, and a US Letter page.",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    page: "letter",
    sceneBreakMark: "#",
  },
  {
    id: "ebook",
    name: "Ebook",
    detail: "Chapter headings and a spaced break between scenes, for a reflowing book.",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    page: "letter",
    sceneBreakMark: "* * *",
  },
  {
    id: "print",
    name: "Print trim",
    detail: "Chapter headings and a 6 by 9 inch page.",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    page: "trade",
    sceneBreakMark: "#",
  },
];

export function presetById(id: string): CompilePreset | null {
  return COMPILE_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Applies a preset's page shape and keeps the pen name and front and back pages. */
export function applyPreset(preset: CompilePreset, current: ManuscriptOptions): ManuscriptOptions {
  return {
    ...current,
    sceneBreaks: preset.sceneBreaks,
    chapterHeadings: preset.chapterHeadings,
    frontMatter: preset.frontMatter,
    page: preset.page,
    sceneBreakMark: preset.sceneBreakMark,
  };
}

/** What a book's saved choices mean for every export format. */
export function optionsFor(book: BookCompile): ManuscriptOptions {
  return {
    penName: book.penName,
    sceneBreaks: book.sceneBreaks,
    chapterHeadings: book.chapterHeadings,
    frontMatter: book.frontMatter,
    synopses: book.synopses === true,
    noteComments: book.noteComments === true,
    page: book.page,
    sceneBreakMark: book.sceneBreakMark,
    matter: matterFrom(book),
    contact: book.contact,
    acts: book.acts,
    interior: book.interior || "plain",
    design: book.design,
    bodyFont: book.bodyFont,
    headingFont: book.headingFont,
    print: book.trim
      ? {
          trim: book.trim,
          widthIn: book.customWidth,
          heightIn: book.customHeight,
          bleed: book.bleed,
        }
      : undefined,
  };
}

/** The first pages of a book: whole scenes until the words run out. Keeps a preview quick. */
export function openingOf(book: BookExport, limit = 3000): BookExport {
  let left = limit;
  const chapters: BookExport["chapters"] = [];
  for (const chapter of book.chapters) {
    if (left <= 0) break;
    const scenes = [];
    for (const scene of chapter.scenes) {
      if (left <= 0) break;
      const words = scene.body.split(/(\s+)/);
      scenes.push({ ...scene, body: words.slice(0, left * 2).join("") });
      left -= Math.ceil(words.length / 2);
    }
    chapters.push({ ...chapter, scenes });
  }
  return { ...book, chapters };
}

export type ExportFormat = "md" | "docx" | "epub" | "pdf" | "fdx" | "fountain";

/** One story of a collection, as a thing of its own with its own title page. */
export function onlyChapter(book: BookExport, index: number): BookExport {
  const chapter = book.chapters[index];
  if (!chapter) return book;
  return { ...book, title: chapter.title, chapters: [{ ...chapter, title: "" }] };
}

export function exportFileName(title: string, format: ExportFormat): string {
  const clean = Array.from(title, (char) =>
    char.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(char) ? " " : char,
  )
    .join("")
    .trim()
    .replace(/[. ]+$/u, "");
  const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(clean);
  return `${reserved ? `_${clean}` : clean || "book"}.${format}`;
}

type Block =
  | { kind: "title" | "byline" | "chapter" | "scene" | "break" | "matter"; text: string }
  | { kind: "prose"; text: string; notes?: MarginNote[] }
  | { kind: "page" };

function paragraphs(text: string): Block[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/u)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => ({ kind: "prose", text: paragraph }));
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Hands each margin note to the paragraph it quotes, or to the first one when that is gone. */
function withNotes(prose: Block[], notes: MarginNote[]): Block[] {
  if (!notes.length || !prose.length) return prose;
  const texts = prose.map((block) =>
    block.kind === "prose" ? oneLine(plainProse(block.text)) : "",
  );
  const held = new Map<number, MarginNote[]>();
  for (const note of notes) {
    if (!note.body.trim()) continue;
    const quote = oneLine(note.quote);
    const at = Math.max(0, quote ? texts.findIndex((text) => text.includes(quote)) : 0);
    held.set(at, [...(held.get(at) ?? []), note]);
  }
  return prose.map((block, index) => {
    const own = held.get(index);
    return own && block.kind === "prose" ? { ...block, notes: own } : block;
  });
}

function matterSection(title: string, body: string | undefined): Block[] {
  const text = body?.trim() ?? "";
  if (!text) return [];
  return [{ kind: "page" }, { kind: "matter", text: title }, ...paragraphs(text)];
}

function blocks(book: BookExport, options: ManuscriptOptions): Block[] {
  const mark = options.sceneBreakMark?.trim() || "#";
  const out: Block[] = [{ kind: "title", text: book.title }];
  if (options.frontMatter && options.penName.trim()) {
    out.push({ kind: "byline", text: options.penName.trim() });
  }
  out.push(
    ...matterSection("Dedication", options.matter?.dedication),
    ...matterSection("Copyright", options.matter?.copyright),
  );
  for (const chapter of book.chapters) {
    if (options.chapterHeadings) out.push({ kind: "chapter", text: chapter.title });
    const synopsis = options.synopses ? chapter.synopsis.trim() : "";
    if (synopsis) out.push({ kind: "prose", text: synopsis });
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) out.push({ kind: "break", text: mark });
      } else {
        out.push({ kind: "scene", text: scene.title });
      }
      out.push(...withNotes(paragraphs(scene.body), scene.notes ?? []));
    });
  }
  out.push(
    ...matterSection("Notes", options.notes),
    ...matterSection("Acknowledgments", options.matter?.acknowledgments),
    ...matterSection("About the author", options.matter?.about),
  );
  return out;
}

export function bookToMarkdown(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): string {
  const lines: string[] = [];
  for (const block of blocks(book, options)) {
    if (block.kind === "title") lines.push(`# ${block.text}`, "");
    else if (block.kind === "byline") lines.push(`by ${block.text}`, "");
    else if (block.kind === "chapter" || block.kind === "matter")
      lines.push(`## ${block.text}`, "");
    else if (block.kind === "scene") lines.push(`### ${block.text}`, "");
    else if (block.kind === "break") lines.push(block.text, "");
    else if (block.kind === "page") lines.push("");
    else lines.push(block.text, "");
  }
  return `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

export async function bookToDocx(
  source: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Promise<Uint8Array> {
  const { book, notes: sources } = numberNotes(source);
  const children: Paragraph[] = [];
  const mark = options.sceneBreakMark?.trim() || "#";
  const notes: MarginNote[] = [];
  for (const block of blocks(book, options)) {
    if (block.kind === "title") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          alignment: "center",
          children: [new TextRun({ text: block.text, ...TYPE })],
        }),
      );
    } else if (block.kind === "byline") {
      children.push(
        new Paragraph({
          alignment: "center",
          children: [new TextRun({ text: `by ${block.text}`, ...TYPE })],
        }),
      );
      children.push(new Paragraph({ children: [new PageBreak()] }));
    } else if (block.kind === "chapter" || block.kind === "matter") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: "center",
          pageBreakBefore: children.length > 0,
          children: [new TextRun({ text: block.text, ...TYPE })],
        }),
      );
    } else if (block.kind === "page") {
      continue;
    } else if (block.kind === "scene") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [new TextRun({ text: block.text, italics: true, ...TYPE })],
        }),
      );
    } else if (block.kind === "break") {
      children.push(
        new Paragraph({
          alignment: "center",
          spacing: { before: 240, after: 240 },
          children: [new TextRun({ text: block.text, ...TYPE })],
        }),
      );
    } else {
      const waiting = options.noteComments
        ? [...((block.kind === "prose" && block.notes) || [])]
        : [];
      for (const part of readProse(block.text)) {
        // Every note of this paragraph rides on its first part.
        const pinned = waiting.splice(0).map((note) => ({ id: notes.push(note) - 1, note }));
        if (part.kind === "rule") {
          children.push(centered([new TextRun({ text: mark, ...TYPE })]));
        } else if (part.image) {
          children.push(centered([pictureRun(part.image, book.pictures?.[part.image.src])]));
        } else if (part.kind === "heading") {
          children.push(centered(commentedRuns(part.runs, pinned)));
        } else {
          children.push(
            new Paragraph({
              spacing: { line: 480 },
              indent:
                part.kind === "quote"
                  ? { left: 720, right: 720 }
                  : part.kind === "item"
                    ? { left: 720, hanging: 360 }
                    : { firstLine: 720 },
              children: [
                ...(part.marker ? [new TextRun({ text: `${part.marker} `, ...TYPE })] : []),
                ...commentedRuns(part.runs, pinned),
              ],
            }),
          );
        }
      }
    }
  }
  const surname = options.penName.trim().split(/\s+/).at(-1) ?? "";
  const running = [surname, book.title.toUpperCase()].filter(Boolean).join(" / ");
  const document = new Document({
    // Word sets its own notes at the foot of the page, where an editor can work on them.
    ...(sources.length
      ? {
          footnotes: Object.fromEntries(
            sources.map((note) => [
              note.number,
              { children: [new Paragraph({ children: wordRuns(noteRuns(note.text)) })] },
            ]),
          ),
        }
      : {}),
    ...(notes.length
      ? {
          comments: {
            children: notes.map((note, id) => ({
              id,
              author: options.penName.trim() || "Author",
              initials: "A",
              ...(Number.isNaN(Date.parse(note.created)) ? {} : { date: new Date(note.created) }),
              children: note.body.split(/\n+/).map((line) => new Paragraph(line)),
            })),
          },
        }
      : {}),
    sections: [
      {
        properties: { titlePage: true },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: "right",
                children: [
                  new TextRun({ children: [`${running} / `, PageNumber.CURRENT], ...TYPE }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });
  return new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer());
}

/** The type a manuscript is sent in: 12 point Courier. */
const TYPE = { font: "Courier New", size: 24, color: "000000" };

/** Word measures pictures in pixels of 1/96 inch. A letter page has 6 by 8 inches of room. */
function pictureRun(image: { src: string; alt: string }, picture?: Picture): WordPart {
  if (!picture) return new TextRun({ text: `[Picture: ${image.alt || "missing"}]`, ...TYPE });
  const size = printedSize(picture, 6, 8);
  return new ImageRun({
    type: picture.type,
    data: picture.bytes,
    transformation: { width: Math.round(size.width * 96), height: Math.round(size.height * 96) },
    altText: { name: image.src, title: image.alt, description: image.alt },
  });
}

type WordPart = TextRun | ImageRun | CommentRangeStart | CommentRangeEnd;

/** A paragraph's runs, with each note's comment around the words it quotes. */
function commentedRuns(runs: ProseRun[], pinned: { id: number; note: MarginNote }[]): WordPart[] {
  if (!pinned.length) return wordRuns(runs);
  const text = runsText(runs);
  const edges = pinned.map(({ id, note }) => {
    const words = note.quote.trim().split(/\s+/).filter(Boolean);
    const found = words.length
      ? new RegExp(
          words.map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("\\s+"),
        ).exec(text)
      : null;
    const from = found?.index ?? 0;
    return { id, from, to: found ? from + found[0].length : text.length };
  });
  const cuts = [...new Set([0, text.length, ...edges.flatMap((edge) => [edge.from, edge.to])])];
  cuts.sort((a, b) => a - b);
  return cuts.flatMap((cut, index): WordPart[] => [
    ...edges
      .filter((edge) => edge.to === cut)
      .flatMap((edge) => [
        new CommentRangeEnd(edge.id),
        new TextRun({ children: [new CommentReference(edge.id)] }),
      ]),
    ...edges.filter((edge) => edge.from === cut).map((edge) => new CommentRangeStart(edge.id)),
    ...(index + 1 < cuts.length ? wordRuns(sliceRuns(runs, cut, cuts[index + 1]!)) : []),
  ]);
}

function centered(children: WordPart[]): Paragraph {
  return new Paragraph({ alignment: "center", spacing: { before: 240, after: 240 }, children });
}

/** A note's words as one paragraph. */
function noteRuns(text: string): ProseRun[] {
  return readProse(text).flatMap((block, index) => [
    ...(index ? [{ text: " ", bold: false, italic: false }] : []),
    ...block.runs,
  ]);
}

function wordRuns(runs: ProseRun[]): TextRun[] {
  return runs.flatMap((run) =>
    run.note !== undefined
      ? [new FootnoteReferenceRun(run.note) as unknown as TextRun]
      : run.text.split("\n").map(
          (text, index) =>
            new TextRun({
              text,
              break: index === 0 ? 0 : 1,
              bold: run.bold,
              italics: run.italic,
              strike: run.strike,
              underline: run.underline ? {} : undefined,
              ...TYPE,
            }),
        ),
  );
}

/** Book CSS lives inside the EPUB, not in the app. Kept plain on purpose. */
function epubCss(options: ManuscriptOptions, fonts: ReturnType<typeof bookFontPackage>): string {
  const design = designFor(options);
  const { body, heading } = fonts;
  // A designed ebook leaves the size to the reader, and sets everything else against it.
  const own = options.design !== undefined;
  const title = own
    ? `${(design.titleSize / design.bodySize).toFixed(2)}em`
    : `${design.titleSize}pt`;
  const spaced = design.paragraphs === "space";
  const drop = { top: 0, some: 12, deep: 25 }[design.titleDrop];
  const weight = design.titleFace === "bold" ? 700 : "normal";
  const slant = design.titleFace === "italic" ? "italic" : "normal";
  return [
    fonts.rules,
    `body { font-family: "${body.name}", ${body.generic}; font-size: ${own ? "1em" : `${design.bodySize}pt`}; line-height: ${design.spacing.toFixed(2)}; margin: 5%; }`,
    `h1, h2, p.number, p.by { font-family: "${heading.name}", ${heading.generic}; }`,
    `h1, h2 { font-weight: ${weight}; font-style: ${slant}; line-height: 1.2; text-align: center; }`,
    `h1 { font-size: ${title}; margin: 1em 0 1.6em; }`,
    `h2 { font-size: ${own ? "1em" : `${design.bodySize}pt`}; }`,
    `div.opening { margin: ${drop}% 0 1.6em; text-align: ${design.titleAlign}; }`,
    `div.opening h1 { margin: 0; text-align: ${design.titleAlign};${design.titleCase === "upper" ? " text-transform: uppercase;" : ""} }`,
    "div.opening p { text-indent: 0; }",
    "div.opening p.number { margin-bottom: 0.4em; }",
    "div.opening img { margin-top: 0.8em; }",
    "em { font-style: italic; }",
    "strong { font-weight: 700; }",
    `p { margin: ${spaced ? "0 0 0.8em" : "0"}; text-indent: ${spaced ? "0" : "1.4em"}; text-align: ${design.align}; }`,
    "p.by, p.break { text-align: center; }",
    "p.by, p.break, p.first, p.item, h1 + p, h2 + p, h3 + p, p.break + p, div.opening + p { text-indent: 0; }",
    "p.break { margin: 1.4em 0; }",
    "p.break img { width: 7.5em; height: 1em; }",
    "p.space { margin: 0; height: 1.6em; }",
    "p.item { margin-left: 1.4em; }",
    "span.drop { float: left; font-size: 3.4em; line-height: 0.8; padding: 0.06em 0.06em 0 0; }",
    "div.centered { margin-top: 25%; }",
    "div.centered p { text-align: center; text-indent: 0; }",
    "div.picture { margin: 1.4em 0; text-align: center; }",
    "div.picture img { max-width: 100%; max-height: 95vh; }",
    "div.picture + p { text-indent: 0; }",
    "h3 { font-size: 1em; text-align: center; margin: 1.4em 0; }",
    "blockquote { margin: 1em 1.4em; }",
    "sup { font-size: 0.7em; line-height: 0; }",
    "sup a { text-decoration: none; }",
    "nav ol { list-style: none; padding: 0; }",
  ].join("\n");
}

/** What stands between two scenes, as a whole paragraph of the ebook. */
function epubBreak(design: BookDesign, mark: string): string {
  if (design.sceneBreak === "mark") return `<p class="break">${escapeXml(mark)}</p>`;
  // An e-reader may drop an empty line, so the space is a real paragraph.
  if (design.sceneBreak === "space") return `<p class="break space">\u00a0</p>`;
  return `<p class="break"><img src="ornament-${design.sceneBreak}.svg" alt="* * *"/></p>`;
}

function epubOpening(design: BookDesign, title: string, number: number | null): string {
  const heading = chapterHeading(design, title, number);
  const main = heading.title || heading.number;
  if (!main.trim()) return "";
  const above = heading.title ? heading.number : "";
  return [
    `<div class="opening">`,
    above ? `<p class="number">${escapeXml(above)}</p>` : "",
    `<h1>${escapeXml(main)}</h1>`,
    design.titleRule ? `<p><img src="ornament-line.svg" alt=""/></p>` : "",
    "</div>",
  ].join("");
}

/** The first paragraph of a chapter, with its drop cap or capitals. */
function epubLead(design: BookDesign, runs: ProseRun[]): string {
  const text = runsText(runs);
  if (design.firstLine === "dropcap") {
    const letter = dropCapOf(text);
    if (!letter) return inlineHtml(runs);
    return `<span class="drop">${escapeXml(letter)}</span>${inlineHtml(sliceRuns(runs, letter.length, text.length))}`;
  }
  if (design.firstLine === "caps") {
    const lead = leadLength(text);
    const capitals = sliceRuns(runs, 0, lead).map((run) => ({
      ...run,
      text: run.text.toUpperCase(),
    }));
    return inlineHtml([...capitals, ...sliceRuns(runs, lead, text.length)]);
  }
  return inlineHtml(runs);
}

interface EpubDoc {
  id: string;
  href: string;
  title: string;
  html: string;
  properties?: string;
  inToc: boolean;
}

interface BookFile {
  name: string;
  data: Uint8Array;
}

export function bookToEpub(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Uint8Array {
  return zipStored(epubFiles(book, options));
}

/** One chapter of the ebook as a page of its own, with its type and pictures inside it. */
export function epubChapter(book: BookExport, options: ManuscriptOptions, chapter = 0): string {
  const files = new Map(epubFiles(book, options).map((file) => [file.name, file.data]));
  const read = (name: string) => new TextDecoder().decode(files.get(`OEBPS/${name}`));
  const inline = (href: string) => {
    const data = files.get(`OEBPS/${href}`);
    if (!data) return href;
    const end = href.split(".").pop() ?? "";
    const type = { svg: "image/svg+xml", jpg: "image/jpeg", woff: "font/woff" }[end];
    let binary = "";
    for (let at = 0; at < data.length; at += 8192) {
      binary += String.fromCharCode(...data.subarray(at, at + 8192));
    }
    return `data:${type ?? `image/${end}`};base64,${btoa(binary)}`;
  };
  const css = read("style.css").replace(
    /url\("([^"]+)"\)/gu,
    (_, href: string) => `url("${inline(href)}")`,
  );
  return read(`chapter-${chapter + 1}.xhtml`)
    .replace(/<link [^>]*>/u, () => `<style>${css}</style>`)
    .replace(/(<img src=")([^"]+)/gu, (_, start: string, href: string) => start + inline(href));
}

function epubFiles(source: BookExport, options: ManuscriptOptions): BookFile[] {
  const { book, notes } = numberNotes(source);
  const title = escapeXml(book.title);
  const author = options.penName.trim();
  const design = designFor(options);
  const fonts = bookFontPackage(options.bodyFont, options.headingFont);
  const mark = epubBreak(design, markFor(options));
  const ornaments = new Set<OrnamentId>();
  if (design.titleRule) ornaments.add("line");
  if (design.sceneBreak !== "mark" && design.sceneBreak !== "space") {
    ornaments.add(design.sceneBreak);
  }
  const numbers = countChapters(book.chapters.map((chapter) => chapter.title));
  const docs: EpubDoc[] = [];
  const pictures = book.pictures ?? {};

  const titleHtml = [`<h1>${title}</h1>`];
  if (options.frontMatter && author) titleHtml.push(`<p class="by">by ${escapeXml(author)}</p>`);
  docs.push({
    id: "title",
    href: "title.xhtml",
    title: book.title,
    html: xhtmlPage(book.title, "frontmatter titlepage", titleHtml.join("\n")),
    inToc: false,
  });

  const matterPages: { id: string; href: string; title: string; type: string; text?: string }[] = [
    {
      id: "copyright",
      href: "copyright.xhtml",
      title: "Copyright",
      type: "frontmatter copyright-page",
      text: options.matter?.copyright,
    },
    {
      id: "dedication",
      href: "dedication.xhtml",
      title: "Dedication",
      type: "frontmatter dedication",
      text: options.matter?.dedication,
    },
  ];
  for (const page of matterPages) {
    const text = page.text?.trim();
    if (!text) continue;
    docs.push({
      id: page.id,
      href: page.href,
      title: page.title,
      html: xhtmlPage(
        page.title,
        page.type,
        page.id === "dedication"
          ? `<div class="centered">${proseHtml(text, mark)}</div>`
          : proseHtml(text, mark, page.title),
      ),
      inToc: page.id !== "dedication",
    });
  }

  const tocDocs: EpubDoc[] = [];
  book.chapters.forEach((chapter, index) => {
    const n = index + 1;
    const heading = options.chapterHeadings
      ? epubOpening(design, chapter.title, numbers[index] ?? null)
      : "";
    let opens = design.firstLine !== "plain";
    const synopsis = options.synopses ? proseHtml(chapter.synopsis, mark) : "";
    const scenes = chapter.scenes
      .map((scene, sceneIndex) => {
        const bits: string[] = [];
        if (options.sceneBreaks) {
          if (sceneIndex > 0) bits.push(mark);
        } else if (scene.title.trim()) {
          bits.push(`<h2>${escapeXml(scene.title)}</h2>`);
        }
        const lead = opens ? (runs: ProseRun[]) => epubLead(design, runs) : undefined;
        bits.push(proseHtml(scene.body, mark, undefined, pictures, lead));
        if (scene.body.trim()) opens = false;
        return bits.join("\n");
      })
      .join("\n");
    tocDocs.push({
      id: `chapter-${n}`,
      href: `chapter-${n}.xhtml`,
      title: chapter.title || `Chapter ${n}`,
      html: xhtmlPage(
        chapter.title || `Chapter ${n}`,
        "bodymatter chapter",
        `${heading}\n${synopsis}\n${scenes}`,
      ),
      inToc: true,
    });
  });

  if (notes.length) {
    const rows = notes.map((note, index) => {
      const heading = note.chapter.trim() && note.chapter !== notes[index - 1]?.chapter;
      const place = book.chapters.findIndex((chapter) =>
        chapter.scenes.some((scene) => scene.body.includes(`\uE000${note.number}\uE001`)),
      );
      return `${heading ? `<h3>${escapeXml(note.chapter)}</h3>` : ""}<p class="item" id="note-${note.number}"><a href="chapter-${place + 1}.xhtml#from-${note.number}">${note.number}.</a> ${inlineHtml(noteRuns(note.text))}</p>`;
    });
    tocDocs.push({
      id: "notes",
      href: "notes.xhtml",
      title: "Notes",
      html: xhtmlPage("Notes", "backmatter endnotes", `<h1>Notes</h1>${rows.join("")}`),
      inToc: true,
    });
  }

  const back: { id: string; href: string; title: string; type: string; text?: string }[] = [
    {
      id: "acknowledgments",
      href: "acknowledgments.xhtml",
      title: "Acknowledgments",
      type: "backmatter acknowledgments",
      text: options.matter?.acknowledgments,
    },
    {
      id: "also-by",
      href: "also-by.xhtml",
      title: "Also by",
      type: "backmatter",
      text: options.matter?.alsoBy,
    },
    {
      id: "about",
      href: "about.xhtml",
      title: "About the author",
      type: "backmatter",
      text: options.matter?.about,
    },
  ];
  for (const page of back) {
    const text = page.text?.trim();
    if (!text) continue;
    tocDocs.push({
      id: page.id,
      href: page.href,
      title: page.title,
      html: xhtmlPage(page.title, page.type, proseHtml(text, mark, page.title)),
      inToc: true,
    });
  }

  const listed = [...docs.filter((doc) => doc.inToc), ...tocDocs];
  const toc = listed
    .map((doc) => `<li><a href="${doc.href}">${escapeXml(doc.title)}</a></li>`)
    .join("");
  const firstChapter = tocDocs.find((doc) => doc.id.startsWith("chapter-"));
  const landmarks = [
    `<li><a epub:type="titlepage" href="title.xhtml">${title}</a></li>`,
    `<li><a epub:type="toc" href="nav.xhtml">Contents</a></li>`,
    firstChapter
      ? `<li><a epub:type="bodymatter" href="${firstChapter.href}">${escapeXml(firstChapter.title)}</a></li>`
      : "",
  ].join("");
  const nav: EpubDoc = {
    id: "nav",
    href: "nav.xhtml",
    title: "Contents",
    properties: "nav",
    inToc: true,
    html: xhtmlPage(
      "Contents",
      "frontmatter toc",
      `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${toc}</ol></nav><nav epub:type="landmarks" hidden="hidden"><ol>${landmarks}</ol></nav>`,
    ),
  };
  const spine = [...docs, nav, ...tocDocs];
  const editionId = `urn:uuid:${crypto.randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const manifest = [
    `<item id="style" href="style.css" media-type="text/css"/>`,
    ...fonts.files.map(
      (file) => `<item id="${file.id}" href="${file.href}" media-type="${file.mediaType}"/>`,
    ),
    ...[...ornaments].map(
      (id) => `<item id="ornament-${id}" href="ornament-${id}.svg" media-type="image/svg+xml"/>`,
    ),
    ...Object.entries(pictures).map(
      ([src, picture], index) =>
        `<item id="picture-${index + 1}" href="${src}" media-type="${pictureMime(picture)}"/>`,
    ),
    ...spine.map(
      (doc) =>
        `<item id="${doc.id}" href="${doc.href}" media-type="application/xhtml+xml"${doc.properties ? ` properties="${doc.properties}"` : ""}/>`,
    ),
  ].join("");
  const itemrefs = spine.map((doc) => `<itemref idref="${doc.id}"/>`).join("");
  const creator = author ? `<dc:creator>${escapeXml(author)}</dc:creator>` : "";
  const opf = `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" version="3.0" xml:lang="en"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${editionId}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">${modified}</meta>${creator}</metadata><manifest>${manifest}</manifest><spine>${itemrefs}</spine></package>`;
  const files = [
    { name: "mimetype", data: textBytes("application/epub+zip") },
    {
      name: "META-INF/container.xml",
      data: textBytes(
        `<?xml version="1.0" encoding="utf-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
      ),
    },
    { name: "OEBPS/content.opf", data: textBytes(opf) },
    {
      name: "OEBPS/style.css",
      data: textBytes(epubCss(options, fonts)),
    },
    ...fonts.files.map((file) => ({ name: `OEBPS/${file.href}`, data: file.bytes })),
    ...[...ornaments].map((id) => ({
      name: `OEBPS/ornament-${id}.svg`,
      data: textBytes(ornamentSvg(id)),
    })),
    ...Object.entries(pictures).map(([src, picture]) => ({
      name: `OEBPS/${src}`,
      data: picture.bytes,
    })),
    ...spine.map((doc) => ({ name: `OEBPS/${doc.href}`, data: textBytes(doc.html) })),
  ];
  return files;
}

/** `mark` is a whole paragraph. It stands where the writer broke a scene inside the text. */
function proseHtml(
  text: string,
  mark: string,
  heading?: string,
  pictures: Pictures = {},
  /** Writes the first paragraph, when it opens a chapter. */
  lead?: (runs: ProseRun[]) => string,
): string {
  const parts: string[] = [];
  if (heading) parts.push(`<h1>${escapeXml(heading)}</h1>`);
  let quoting = false;
  let first = lead;
  for (const block of readProse(text)) {
    if (quoting !== (block.kind === "quote")) {
      quoting = !quoting;
      parts.push(quoting ? "<blockquote>" : "</blockquote>");
    }
    const html = inlineHtml(block.runs);
    if (block.image) {
      const { src, alt } = block.image;
      parts.push(
        pictures[src]
          ? `<div class="picture"><img src="${src}" alt="${escapeXml(alt)}"/></div>`
          : `<p class="break">[Picture: ${escapeXml(alt || "missing")}]</p>`,
      );
    } else if (block.kind === "rule") parts.push(mark);
    else if (block.kind === "heading") parts.push(`<h3>${html}</h3>`);
    else if (block.kind === "item")
      parts.push(`<p class="item">${block.marker ? `${block.marker} ` : ""}${html}</p>`);
    else parts.push(`<p>${first ? first(block.runs) : html}</p>`);
    if (block.kind !== "rule" && !block.image) first = undefined;
  }
  if (quoting) parts.push("</blockquote>");
  return parts.join("\n");
}

function inlineHtml(runs: ProseRun[]): string {
  return runs
    .map((run) => {
      if (run.note !== undefined) {
        return `<sup><a epub:type="noteref" href="notes.xhtml#note-${run.note}" id="from-${run.note}">${run.note}</a></sup>`;
      }
      let piece = escapeXml(run.text).replace(/\n/g, "<br/>");
      if (run.strike) piece = `<del>${piece}</del>`;
      if (run.underline) piece = `<u>${piece}</u>`;
      if (run.italic) piece = `<em>${piece}</em>`;
      if (run.bold) piece = `<strong>${piece}</strong>`;
      return piece;
    })
    .join("");
}

function xhtmlPage(title: string, epubType: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body epub:type="${epubType}">${body}</body></html>`;
}

export async function bookToPdf(
  source: BookExport,
  options: ManuscriptOptions = defaultManuscript,
  /** Hears where every page went, for a preview. Only a print page has a layout. */
  onLayout?: (layout: PrintLayout) => void,
): Promise<Uint8Array> {
  const { book, notes } = numberNotes(source);
  const document = await PDFDocument.create();
  document.setTitle(book.title);
  if (options.penName.trim()) document.setAuthor(options.penName.trim());
  document.registerFontkit(fontkit);
  if (options.print?.trim) {
    const body = await embedFamily(document, options.bodyFont, "literata");
    const heading = await embedFamily(document, options.headingFont, "source-sans-3");
    const measure = (text: string, size: number, run?: ProseRun, title?: boolean) =>
      faceFor(
        title ? heading : body,
        run ?? { text, bold: false, italic: false },
      ).widthOfTextAtSize(text, run?.note === undefined ? size : size * NOTE_SIZE);
    const design = designFor(options);
    const layout = layoutPrint(book, { ...options, notes: notesPage(notes) }, measure);
    onLayout?.(layout);
    const drawn = new Map<string, PDFImage>();
    for (const [src, picture] of Object.entries(book.pictures ?? {})) {
      if (picture.type === "png") drawn.set(src, await document.embedPng(picture.bytes));
      if (picture.type === "jpg") drawn.set(src, await document.embedJpg(picture.bytes));
    }
    const headingMeasure = (text: string, size: number) =>
      heading.regular.widthOfTextAtSize(text, size);
    for (const [index, sheet] of layout.sheets.entries()) {
      const page = document.addPage([layout.pageWidth, layout.pageHeight]);
      const box = (index + 1) % 2 === 1 ? layout.recto : layout.verso;
      const recto = (index + 1) % 2 === 1;
      const small = (text: string, y: number, align: "left" | "center" | "right") => {
        assertGlyphs(text, heading.chars.get(heading.regular)!);
        const width = headingMeasure(text, 9);
        const x =
          align === "left"
            ? box.left
            : align === "right"
              ? box.right - width
              : (box.left + box.right - width) / 2;
        page.drawText(text, { x, y, font: heading.regular, size: 9 });
      };
      const outside = recto ? "right" : "left";
      if (sheet.header) {
        // A page number at the top takes the outer corner, and the header the inner one.
        const beside = design.folio === "top";
        const room = box.right - box.left - (beside ? 36 : 0);
        const header = fit(sheet.header, 9, room, headingMeasure);
        small(header, box.top - 9, beside ? (recto ? "left" : "right") : "center");
      }
      if (sheet.number !== null) {
        const top = design.folio === "top";
        const align = design.folio === "center" ? "center" : outside;
        small(String(sheet.number), top ? box.top - 9 : box.bottom + 2, align);
      }
      const { leading } = layout;
      const start = box.top - layout.firstLine;
      sheet.lines.forEach((line, row) => {
        const y = start - leading * row;
        const image = line.picture && drawn.get(line.picture.src);
        if (line.picture && image) {
          const { width, height, rows } = line.picture;
          const x = (box.left + box.right - width) / 2;
          const slack = Math.max(0, rows * leading - height) / 2;
          page.drawImage(image, { x, y: y + leading * 0.75 - slack - height, width, height });
          return;
        }
        if (line.ornament) {
          drawOrnament(page, line, y, box);
          return;
        }
        if (line.drop) {
          const { text, size, rows, run } = line.drop;
          const font = faceFor(body, run);
          assertGlyphs(text, body.chars.get(font)!);
          page.drawText(text, { x: box.left, y: y - leading * (rows - 1), font, size });
        }
        if (line.end) {
          const width = body.regular.widthOfTextAtSize(line.end, line.size);
          page.drawText(line.end, { x: box.right - width, y, font: body.regular, size: line.size });
        }
        if (line.text) drawBookLine(page, line, y, box, body, heading);
      });
    }
    if (layout.sheets.length === 0) document.addPage([layout.pageWidth, layout.pageHeight]);
    return document.save();
  }
  const font = await document.embedFont(manuscriptFont, { subset: true });
  const supported = new Set(font.getCharacterSet());
  const layout = pageLayout(options.page);
  const mark = options.sceneBreakMark?.trim() || "#";
  const pages: ProseRun[][][] = [[]];
  const pushLine = (line: ProseRun[]) => {
    const current = pages[pages.length - 1] ?? [];
    if (current.length >= layout.lines) pages.push([]);
    pages[pages.length - 1]?.push(line);
  };
  const pushText = (runs: ProseRun[], indent = "") => {
    const clean = runs.map((run) => ({
      ...run,
      text: (run.note === undefined ? run.text : `[${run.text}]`)
        .normalize("NFC")
        .replaceAll("\t", "    "),
    }));
    const text = runsText(clean);
    const unsupported = Array.from(text).find(
      (char) => char !== "\n" && !supported.has(char.codePointAt(0)!),
    );
    if (unsupported) {
      throw new Error(
        `The PDF font cannot display “${unsupported}”. Export as DOCX, EPUB, or Markdown to keep that character.`,
      );
    }
    let cursor = 0;
    for (const line of text.split("\n")) {
      let at = cursor;
      for (const row of wrap(line, layout.width - indent.length)) {
        const slice = sliceRuns(clean, at, at + row.length);
        pushLine(indent ? [{ text: indent, bold: false, italic: false }, ...slice] : slice);
        at += row.length;
        if (text[at] === " ") at += 1;
      }
      cursor += line.length + 1;
    }
  };
  const plain = (text: string): ProseRun[] => [{ text, bold: false, italic: false }];
  for (const block of blocks(book, { ...options, notes: notesPage(notes) })) {
    if (block.kind === "page") {
      if ((pages[pages.length - 1]?.length ?? 0) > 0) pages.push([]);
      continue;
    }
    if (block.kind === "prose") {
      for (const part of readProse(block.text)) {
        if (part.kind === "rule") pushText(plain(mark));
        else if (part.image) pushText(plain(`[Picture: ${part.image.alt || "no description"}]`));
        else if (part.marker) pushText([...plain(`${part.marker} `), ...part.runs], "  ");
        else pushText(part.runs, part.kind === "quote" ? "    " : "");
        pushLine([]);
      }
      continue;
    }
    pushText(plain(block.kind === "byline" ? `by ${block.text}` : block.text));
    if (block.kind !== "scene") pushLine([]);
  }
  const drawn = pages.some((page) => page.some((line) => line.length)) ? pages : [[]];
  for (const lines of drawn) {
    const page = document.addPage(layout.size);
    lines.forEach((line, row) => {
      let x = layout.x;
      const y = layout.top - 16 * row;
      for (const run of line) {
        // One monospace face: italics are slanted, and bold is outlined.
        const style = { y, font, size: 12, ...(run.italic ? { ySkew: degrees(12) } : {}) };
        if (run.bold) {
          page.pushOperators(
            pushGraphicsState(),
            setTextRenderingMode(TextRenderingMode.FillAndOutline),
            setLineWidth(0.45),
          );
        }
        page.drawText(run.text, { x, ...style });
        if (run.bold) page.pushOperators(popGraphicsState());
        const width = font.widthOfTextAtSize(run.text, 12);
        drawRules(page, run, x, y, width, 12);
        x += width;
      }
    });
  }
  return document.save();
}

function pageLayout(page: ManuscriptOptions["page"]): {
  size: [number, number];
  width: number;
  lines: number;
  x: number;
  top: number;
} {
  if (page === "trade") return { size: [432, 648], width: 44, lines: 32, x: 54, top: 576 };
  return { size: [612, 792], width: 64, lines: 40, x: 72, top: 720 };
}

interface EmbeddedFamily {
  regular: PDFFont;
  italic: PDFFont;
  bold: PDFFont;
  boldItalic: PDFFont;
  chars: Map<PDFFont, Set<number>>;
}

async function embedFamily(
  document: PDFDocument,
  id: string | undefined,
  fallback: string,
): Promise<EmbeddedFamily> {
  const cache = new Map<string, PDFFont>();
  const load = async (face: BookFontFace) => {
    const data = bookFontData(id || fallback, face);
    const hit = cache.get(data);
    if (hit) return hit;
    const font = await document.embedFont(data, { subset: true });
    cache.set(data, font);
    return font;
  };
  const regular = await load("400");
  const italic = await load("400i");
  const bold = await load("700");
  const boldItalic = await load("700i");
  const chars = new Map<PDFFont, Set<number>>();
  for (const font of [regular, italic, bold, boldItalic]) {
    if (!chars.has(font)) chars.set(font, new Set(font.getCharacterSet()));
  }
  return { regular, italic, bold, boldItalic, chars };
}

function drawOrnament(page: PDFPage, line: PrintLine, y: number, box: PrintBox) {
  const path = ornamentPath(line.ornament ?? "");
  if (!path) return;
  // A rule under a title at the side starts where the title does.
  const x =
    line.align === "left"
      ? box.left - 36
      : line.align === "right"
        ? box.right - 84
        : (box.left + box.right) / 2 - 60;
  page.drawSvgPath(path, { x, y: y + 8 + line.size * 0.3, color: rgb(0, 0, 0) });
}

function faceFor(family: EmbeddedFamily, run: ProseRun): PDFFont {
  if (run.bold && run.italic) return family.boldItalic;
  if (run.bold) return family.bold;
  if (run.italic) return family.italic;
  return family.regular;
}

/** A note's number, against the words it follows. */
const NOTE_SIZE = 0.65;

function drawBookLine(
  page: PDFPage,
  line: PrintLine,
  y: number,
  box: PrintBox,
  body: EmbeddedFamily,
  heading: EmbeddedFamily,
) {
  const family = line.role === "heading" ? heading : body;
  const runs = line.runs?.length ? line.runs : [{ text: line.text, bold: false, italic: false }];
  const pieces = runs.filter((run) => run.text).map((run) => ({ run, font: faceFor(family, run) }));
  if (pieces.length === 0) return;
  for (const { run, font } of pieces) assertGlyphs(run.text, family.chars.get(font)!);
  const width = pieces.reduce(
    (sum, { run, font }) =>
      sum + font.widthOfTextAtSize(run.text, line.size * (run.note === undefined ? 1 : NOTE_SIZE)),
    0,
  );
  const inset = line.inset ?? 0;
  const room = box.right - box.left - inset - (line.insetRight ?? 0);
  const gaps = (runsText(runs).match(/ /g) ?? []).length;
  const spread = line.justify && gaps ? Math.max(0, room - width) / gaps : 0;
  // A line too short to spread without holes in it stays ragged.
  const gap = spread > line.size * 0.6 ? 0 : spread;
  let x =
    line.align === "center"
      ? (box.left + box.right - width) / 2
      : line.align === "right"
        ? box.right - width
        : box.left + inset;
  for (const { run, font } of pieces) {
    const from = x;
    const words = gap ? run.text.split(/(?<= )/u) : [run.text];
    for (const word of words) {
      const raised = run.note !== undefined;
      const size = raised ? line.size * NOTE_SIZE : line.size;
      page.drawText(word, { x, y: raised ? y + line.size * 0.33 : y, font, size });
      x += font.widthOfTextAtSize(word, size) + (word.endsWith(" ") ? gap : 0);
    }
    drawRules(page, run, from, y, x - from, line.size);
  }
}

function drawRules(
  page: PDFPage,
  run: ProseRun,
  x: number,
  y: number,
  width: number,
  size: number,
) {
  const at = [
    ...(run.underline ? [y - size * 0.12] : []),
    ...(run.strike ? [y + size * 0.28] : []),
  ];
  for (const height of at) {
    page.drawLine({
      start: { x, y: height },
      end: { x: x + width, y: height },
      thickness: size * 0.05,
    });
  }
}

function assertGlyphs(text: string, supported: Set<number>) {
  const unsupported = Array.from(text.normalize("NFC")).find(
    (char) => !supported.has(char.codePointAt(0)!),
  );
  if (unsupported) {
    throw new Error(
      `The PDF font cannot display “${unsupported}”. Export as DOCX, EPUB, or Markdown to keep that character.`,
    );
  }
}

function fit(
  text: string,
  size: number,
  width: number,
  measure: (text: string, size: number) => number,
): string {
  if (measure(text, size) <= width) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`, size) > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function wrap(line: string, width: number): string[] {
  const rows: string[] = [];
  let characters = Array.from(line);
  while (characters.length > width) {
    const lastSpace = characters.lastIndexOf(" ", width);
    const end = lastSpace > 0 ? lastSpace : width;
    rows.push(characters.slice(0, end).join(""));
    characters = characters.slice(end + (lastSpace > 0 ? 1 : 0));
  }
  rows.push(characters.join(""));
  return rows;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = textBytes(file.name);
    const crc = crc32(file.data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, file.data.length, true);
    view.setUint32(22, file.data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    parts.push(local, file.data);
    const dir = new Uint8Array(46 + name.length);
    const dirView = new DataView(dir.buffer);
    dirView.setUint32(0, 0x02014b50, true);
    dirView.setUint16(4, 20, true);
    dirView.setUint16(6, 20, true);
    dirView.setUint32(16, crc, true);
    dirView.setUint32(20, file.data.length, true);
    dirView.setUint32(24, file.data.length, true);
    dirView.setUint16(28, name.length, true);
    dirView.setUint32(42, offset, true);
    dir.set(name, 46);
    central.push(dir);
    offset += local.length + file.data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
