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
      for (const paragraph of scene.body.split(/\n{2,}/u)) {
        const text = paragraph.replace(/\s+/g, " ").trim();
        if (text) out.push({ kind: "prose", text });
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
          children: [new TextRun({ text: block.text, font: "Courier New", size: 24 })],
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
  const xhtml = blocks(book, options)
    .map((block) => {
      const text = escapeXml(block.text);
      if (block.kind === "title") return `<h1>${text}</h1>`;
      if (block.kind === "byline") return `<p class="by">by ${text}</p>`;
      if (block.kind === "chapter") return `<h2>${text}</h2>`;
      if (block.kind === "scene") return `<h3>${text}</h3>`;
      if (block.kind === "break") return `<p class="break">#</p>`;
      return `<p>${text}</p>`;
    })
    .join("\n");
  const title = escapeXml(book.title);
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
        `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">joy-local</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language>${options.penName.trim() ? `<dc:creator>${escapeXml(options.penName.trim())}</dc:creator>` : ""}</metadata><manifest><item id="story" href="story.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="story"/></spine></package>`,
      ),
    },
    {
      name: "OEBPS/story.xhtml",
      data: textBytes(
        `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${xhtml}</body></html>`,
      ),
    },
  ];
  return zipStored(files);
}

export function bookToPdf(
  book: BookExport,
  options: ManuscriptOptions = defaultManuscript,
): Uint8Array {
  const lines: string[] = [];
  for (const block of blocks(book, options)) {
    if (block.kind === "title") lines.push(block.text, "");
    else if (block.kind === "byline") lines.push(`by ${block.text}`, "");
    else if (block.kind === "chapter") lines.push("", block.text, "");
    else if (block.kind === "scene") lines.push(block.text);
    else if (block.kind === "break") lines.push("", "#", "");
    else lines.push(...wrap(block.text, 60), "");
  }
  return textPdf(lines.length ? lines : [book.title]);
}

function wrap(text: string, width: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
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

function textPdf(lines: string[]): Uint8Array {
  const pageSize = 40;
  const pages: string[][] = [];
  for (let index = 0; index < lines.length; index += pageSize) {
    pages.push(lines.slice(index, index + pageSize));
  }
  const objects: string[] = [];
  const pageIds: number[] = [];
  let next = 3;
  const fontId = 3 + pages.length * 2;
  // catalog 1, pages 2, then pairs of page+content, then font
  for (let index = 0; index < pages.length; index += 1) {
    pageIds.push(next);
    next += 2;
  }
  const kids = pageIds.map((id) => `${id} 0 R`).join(" ");
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  pages.forEach((page, index) => {
    const pageId = pageIds[index] ?? 0;
    const contentId = pageId + 1;
    const commands = ["BT", "/F1 12 Tf", "72 740 Td", "16 TL"];
    page.forEach((line, lineIndex) => {
      const text = pdfText(line);
      commands.push(lineIndex === 0 ? `(${text}) Tj` : `T* (${text}) Tj`);
    });
    commands.push("ET");
    const stream = commands.join("\n");
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`;
    objects[contentId] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objects[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>";
  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    if (!objects[id]) continue;
    offsets[id] = body.length;
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = body.length;
  let table = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    table += `${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  body += `${table}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return textBytes(body);
}

function pdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}
