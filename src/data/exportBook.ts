import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import manuscriptFont from "@/assets/DejaVuSansMono.woff?inline";
import { Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from "docx";
import type { BookExport } from "./types";

export interface ManuscriptOptions {
  penName: string;
  sceneBreaks: boolean;
  chapterHeadings: boolean;
  frontMatter: boolean;
}

export const defaultManuscript: ManuscriptOptions = {
  penName: "",
  sceneBreaks: false,
  chapterHeadings: true,
  frontMatter: false,
};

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
  | { kind: "title" | "byline" | "chapter" | "scene" | "break"; text: string }
  | { kind: "prose"; text: string };

function blocks(book: BookExport, options: ManuscriptOptions): Block[] {
  const out: Block[] = [{ kind: "title", text: book.title }];
  if (options.frontMatter && options.penName.trim()) {
    out.push({ kind: "byline", text: options.penName.trim() });
  }
  for (const chapter of book.chapters) {
    if (options.chapterHeadings) out.push({ kind: "chapter", text: chapter.title });
    const synopsis = chapter.synopsis.trim();
    if (synopsis) out.push({ kind: "prose", text: synopsis });
    chapter.scenes.forEach((scene, index) => {
      if (options.sceneBreaks) {
        if (index > 0) out.push({ kind: "break", text: "#" });
      } else {
        out.push({ kind: "scene", text: scene.title });
      }
      for (const paragraph of scene.body.replace(/\r\n?/g, "\n").split(/\n{2,}/u)) {
        if (paragraph.trim()) out.push({ kind: "prose", text: paragraph });
      }
    });
  }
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
    else if (block.kind === "chapter") lines.push(`## ${block.text}`, "");
    else if (block.kind === "scene") lines.push(`### ${block.text}`, "");
    else if (block.kind === "break") lines.push(block.text, "");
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
    } else if (block.kind === "chapter") {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: "center",
          pageBreakBefore: children.length > 0,
          children: [new TextRun({ text: block.text, font: "Courier New", size: 24 })],
        }),
      );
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
          children: [new TextRun({ text: "#", font: "Courier New", size: 24 })],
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

export function bookToEpub(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Uint8Array {
  const chapters: { id: string; title: string }[] = [];
  const xhtml = blocks(book, options)
    .map((block) => {
      const text = escapeXml(block.text);
      if (block.kind === "title") return `<h1 id="start">${text}</h1>`;
      if (block.kind === "byline") return `<p class="by">by ${text}</p>`;
      if (block.kind === "chapter") {
        const id = `chapter-${chapters.length + 1}`;
        chapters.push({ id, title: text });
        return `<h2 id="${id}">${text}</h2>`;
      }
      if (block.kind === "scene") return `<h3>${text}</h3>`;
      if (block.kind === "break") return `<p class="break">#</p>`;
      return `<p>${text.replace(/\n/g, "<br/>")}</p>`;
    })
    .join("\n");
  const title = escapeXml(book.title);
  const editionId = `urn:uuid:${crypto.randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const entries = chapters.length ? chapters : [{ id: "start", title }];
  const toc = entries
    .map(({ id, title }) => `<li><a href="story.xhtml#${id}">${title}</a></li>`)
    .join("");
  const files = [
    { name: "mimetype", data: textBytes("application/epub+zip") },
    {
      name: "META-INF/container.xml",
      data: textBytes(
        `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
      ),
    },
    {
      name: "OEBPS/content.opf",
      data: textBytes(
        `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${editionId}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">${modified}</meta>${options.penName.trim() ? `<dc:creator>${escapeXml(options.penName.trim())}</dc:creator>` : ""}</metadata><manifest><item id="toc" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="story" href="story.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="story"/></spine></package>`,
      ),
    },
    {
      name: "OEBPS/nav.xhtml",
      data: textBytes(
        `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en"><head><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${toc}</ol></nav></body></html>`,
      ),
    },
    {
      name: "OEBPS/story.xhtml",
      data: textBytes(
        `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="en" xml:lang="en"><head><title>${title}</title></head><body>${xhtml}</body></html>`,
      ),
    },
  ];
  return zipStored(files);
}

export async function bookToPdf(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  document.setTitle(book.title);
  if (options.penName.trim()) document.setAuthor(options.penName.trim());
  document.registerFontkit(fontkit);
  const font = await document.embedFont(manuscriptFont, { subset: true });
  const supported = new Set(font.getCharacterSet());
  const lines: string[] = [];
  for (const block of blocks(book, options)) {
    const text = (block.kind === "byline" ? `by ${block.text}` : block.text).normalize("NFC");
    for (const line of text.replaceAll("\t", "    ").split("\n")) {
      const unsupported = Array.from(line).find((char) => !supported.has(char.codePointAt(0)!));
      if (unsupported) {
        throw new Error(
          `The PDF font cannot display “${unsupported}”. Export as DOCX, EPUB, or Markdown to keep that character.`,
        );
      }
      lines.push(...wrap(line, 64));
    }
    if (block.kind !== "scene") lines.push("");
  }
  const linesPerPage = 40;
  for (let index = 0; index < lines.length; index += linesPerPage) {
    const page = document.addPage([612, 792]);
    lines.slice(index, index + linesPerPage).forEach((line, row) => {
      if (line) page.drawText(line, { x: 72, y: 720 - 16 * row, font, size: 12 });
    });
  }
  return document.save();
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
