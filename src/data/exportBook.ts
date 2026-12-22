import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import manuscriptFont from "@/assets/DejaVuSansMono.woff?inline";
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from "docx";
import { bookFontData, bookFontPackage, type BookFontFace } from "./bookFonts";
import { matterFrom, type BookCompile } from "./compile";
import { interiorStyle } from "./interior";
import { layoutPrint, type PrintBox, type PrintLine } from "./printBook";
import { emphasisRuns, type EmphasisRun } from "./emphasis";
import type { BookExport } from "./types";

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
  sceneBreaks: boolean;
  chapterHeadings: boolean;
  frontMatter: boolean;
  /** Omitted means the existing US Letter page. `trade` is 6 by 9 inches. */
  page?: "letter" | "trade";
  /** Mark between scenes when scene breaks are on. Omitted means "#". */
  sceneBreakMark?: string;
  matter?: Partial<MatterPages>;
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
  interior?: "plain" | "novel" | "compact";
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
    page: book.page,
    sceneBreakMark: book.sceneBreakMark,
    matter: matterFrom(book),
    interior: book.interior || "plain",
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

export function exportFileName(title: string, format: "md" | "docx" | "epub" | "pdf"): string {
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
  | { kind: "prose"; text: string }
  | { kind: "page" };

function paragraphs(text: string): Block[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/u)
    .filter((paragraph) => paragraph.trim())
    .map((paragraph) => ({ kind: "prose", text: paragraph }));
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
    const synopsis = chapter.synopsis.trim();
    if (synopsis) out.push({ kind: "prose", text: synopsis });
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) out.push({ kind: "break", text: mark });
      } else {
        out.push({ kind: "scene", text: scene.title });
      }
      out.push(...paragraphs(scene.body));
    });
  }
  out.push(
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
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Promise<Uint8Array> {
  const children: Paragraph[] = [];
  for (const block of blocks(book, options)) {
    if (block.kind === "title") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.TITLE,
          alignment: "center",
          children: [new TextRun({ text: block.text, font: "Courier New", size: 24 })],
        }),
      );
    } else if (block.kind === "byline") {
      children.push(
        new Paragraph({
          alignment: "center",
          children: [new TextRun({ text: `by ${block.text}`, font: "Courier New", size: 24 })],
        }),
      );
      children.push(new Paragraph({ children: [new PageBreak()] }));
    } else if (block.kind === "chapter" || block.kind === "matter") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: "center",
          pageBreakBefore: children.length > 0,
          children: [new TextRun({ text: block.text, font: "Courier New", size: 24 })],
        }),
      );
    } else if (block.kind === "page") {
      continue;
    } else if (block.kind === "scene") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [
            new TextRun({ text: block.text, font: "Courier New", italics: true, size: 24 }),
          ],
        }),
      );
    } else if (block.kind === "break") {
      children.push(
        new Paragraph({
          alignment: "center",
          spacing: { before: 240, after: 240 },
          children: [new TextRun({ text: block.text, font: "Courier New", size: 24 })],
        }),
      );
    } else {
      children.push(
        new Paragraph({
          spacing: { line: 480 },
          children: block.text
            .split("\n")
            .map(
              (text, index) =>
                new TextRun({ text, break: index === 0 ? 0 : 1, font: "Courier New", size: 24 }),
            ),
        }),
      );
    }
  }
  const document = new Document({ sections: [{ children }] });
  return new Uint8Array(await (await Packer.toBlob(document)).arrayBuffer());
}

/** Book CSS lives inside the EPUB, not in the app. Kept plain on purpose. */
function epubCss(
  style: ReturnType<typeof interiorStyle>,
  bodyName: string,
  bodyGeneric: string,
  headingName: string,
  headingGeneric: string,
  fontRules: string,
): string {
  return [
    fontRules,
    `body { font-family: "${bodyName}", ${bodyGeneric}; font-size: ${style.bodySize}pt; line-height: ${(style.leading / style.bodySize).toFixed(2)}; margin: 5%; }`,
    `h1, h2 { font-family: "${headingName}", ${headingGeneric}; font-weight: normal; text-align: center; }`,
    `h1 { font-size: ${style.titleSize}pt; }`,
    `h2 { font-size: ${style.bodySize}pt; }`,
    "em { font-style: italic; }",
    "strong { font-weight: 700; }",
    "p.by, p.break { text-align: center; }",
    "p.break { margin: 1.4em 0; }",
    "nav ol { list-style: none; padding: 0; }",
  ].join("\n");
}

interface EpubDoc {
  id: string;
  href: string;
  title: string;
  html: string;
  properties?: string;
  inToc: boolean;
}

export function bookToEpub(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Uint8Array {
  const title = escapeXml(book.title);
  const author = options.penName.trim();
  const style = interiorStyle(options.interior);
  const fonts = bookFontPackage(options.bodyFont, options.headingFont);
  const mark = escapeXml(style.sceneBreak || options.sceneBreakMark?.trim() || "#");
  const docs: EpubDoc[] = [];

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
      html: xhtmlPage(page.title, page.type, proseHtml(text, page.title)),
      inToc: true,
    });
  }

  const tocDocs: EpubDoc[] = [];
  book.chapters.forEach((chapter, index) => {
    const n = index + 1;
    const heading = options.chapterHeadings ? `<h1>${escapeXml(chapter.title)}</h1>` : "";
    const synopsis = chapter.synopsis.trim() ? `<p>${escapeXml(chapter.synopsis.trim())}</p>` : "";
    const scenes = chapter.scenes
      .map((scene, sceneIndex) => {
        const bits: string[] = [];
        if (options.sceneBreaks) {
          if (sceneIndex > 0) bits.push(`<p class="break">${mark}</p>`);
        } else if (scene.title.trim()) {
          bits.push(`<h2>${escapeXml(scene.title)}</h2>`);
        }
        bits.push(proseHtml(scene.body));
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
      html: xhtmlPage(page.title, page.type, proseHtml(text, page.title)),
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
      data: textBytes(
        epubCss(
          style,
          fonts.body.name,
          fonts.body.generic,
          fonts.heading.name,
          fonts.heading.generic,
          fonts.rules,
        ),
      ),
    },
    ...fonts.files.map((file) => ({ name: `OEBPS/${file.href}`, data: file.bytes })),
    ...spine.map((doc) => ({ name: `OEBPS/${doc.href}`, data: textBytes(doc.html) })),
  ];
  return zipStored(files);
}

function proseHtml(text: string, heading?: string): string {
  const parts: string[] = [];
  if (heading) parts.push(`<h1>${escapeXml(heading)}</h1>`);
  for (const paragraph of text.replace(/\r\n?/g, "\n").split(/\n{2,}/u)) {
    if (!paragraph.trim()) continue;
    const html = paragraph
      .split("\n")
      .map((line) => inlineHtml(line))
      .join("<br/>");
    if (html) parts.push(`<p>${html}</p>`);
  }
  return parts.join("\n");
}

function inlineHtml(text: string): string {
  return emphasisRuns(text)
    .map((run) => {
      let piece = escapeXml(run.text);
      if (!piece) return "";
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
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.setTitle(book.title);
  if (options.penName.trim()) document.setAuthor(options.penName.trim());
  document.registerFontkit(fontkit);
  if (options.print?.trim) {
    const body = await embedFamily(document, options.bodyFont, "literata");
    const heading = await embedFamily(document, options.headingFont, "source-sans-3");
    const measure = (text: string, size: number) =>
      Math.max(
        body.regular.widthOfTextAtSize(text, size),
        body.italic.widthOfTextAtSize(text, size),
        body.bold.widthOfTextAtSize(text, size),
        body.boldItalic.widthOfTextAtSize(text, size),
      );
    const layout = layoutPrint(book, options, measure);
    const headingMeasure = (text: string, size: number) =>
      heading.regular.widthOfTextAtSize(text, size);
    for (const [index, sheet] of layout.sheets.entries()) {
      const page = document.addPage([layout.pageWidth, layout.pageHeight]);
      const box = (index + 1) % 2 === 1 ? layout.recto : layout.verso;
      if (sheet.header) {
        const header = fit(sheet.header, 9, box.right - box.left, headingMeasure);
        assertGlyphs(header, heading.chars.get(heading.regular)!);
        page.drawText(header, { x: box.left, y: box.top - 10, font: heading.regular, size: 9 });
      }
      if (sheet.number !== null) {
        const folio = String(sheet.number);
        const folioWidth = heading.regular.widthOfTextAtSize(folio, 9);
        assertGlyphs(folio, heading.chars.get(heading.regular)!);
        page.drawText(folio, {
          x: (box.left + box.right - folioWidth) / 2,
          y: box.bottom + 2,
          font: heading.regular,
          size: 9,
        });
      }
      const leading = interiorStyle(options.interior).leading;
      const start = box.top - (sheet.kind === "text" ? leading + 12 : leading);
      sheet.lines.forEach((line, row) => {
        const y = start - leading * row;
        if (!line.text || y < box.bottom + 16) return;
        drawBookLine(page, line, y, box, body, heading);
      });
    }
    if (layout.sheets.length === 0) document.addPage([layout.pageWidth, layout.pageHeight]);
    return document.save();
  }
  const font = await document.embedFont(manuscriptFont, { subset: true });
  const supported = new Set(font.getCharacterSet());
  const layout = pageLayout(options.page);
  const pages: string[][] = [[]];
  const pushLine = (line: string) => {
    const current = pages[pages.length - 1] ?? [];
    if (current.length >= layout.lines) pages.push([]);
    pages[pages.length - 1]?.push(line);
  };
  for (const block of blocks(book, options)) {
    if (block.kind === "page") {
      if ((pages[pages.length - 1]?.length ?? 0) > 0) pages.push([]);
      continue;
    }
    const text = (block.kind === "byline" ? `by ${block.text}` : block.text).normalize("NFC");
    for (const line of text.replaceAll("\t", "    ").split("\n")) {
      const unsupported = Array.from(line).find((char) => !supported.has(char.codePointAt(0)!));
      if (unsupported) {
        throw new Error(
          `The PDF font cannot display “${unsupported}”. Export as DOCX, EPUB, or Markdown to keep that character.`,
        );
      }
      for (const row of wrap(line, layout.width)) pushLine(row);
    }
    if (block.kind !== "scene") pushLine("");
  }
  const drawn = pages.some((page) => page.some((line) => line)) ? pages : [[]];
  for (const lines of drawn) {
    const page = document.addPage(layout.size);
    lines.forEach((line, row) => {
      if (line) page.drawText(line, { x: layout.x, y: layout.top - 16 * row, font, size: 12 });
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

function faceFor(family: EmbeddedFamily, run: EmphasisRun, heading: boolean): PDFFont {
  if (heading) return family.regular;
  if (run.bold && run.italic) return family.boldItalic;
  if (run.bold) return family.bold;
  if (run.italic) return family.italic;
  return family.regular;
}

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
  const visible = runs.filter((run) => run.text);
  if (visible.length === 0) return;
  for (const run of visible) {
    const font = faceFor(family, run, line.role === "heading");
    assertGlyphs(run.text, family.chars.get(font)!);
  }
  const width = visible.reduce((sum, run) => {
    const font = faceFor(family, run, line.role === "heading");
    return sum + font.widthOfTextAtSize(run.text, line.size);
  }, 0);
  let x = line.align === "center" ? (box.left + box.right - width) / 2 : box.left;
  for (const run of visible) {
    const font = faceFor(family, run, line.role === "heading");
    page.drawText(run.text, { x, y, font, size: line.size });
    x += font.widthOfTextAtSize(run.text, line.size);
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
