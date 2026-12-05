import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import type { BookExport } from "./types";

export function bookToMarkdown(book: BookExport): string {
  const lines: string[] = [`# ${book.title}`, ""];
  for (const chapter of book.chapters) {
    lines.push(`## ${chapter.title}`, "");
    const synopsis = chapter.synopsis.trim();
    if (synopsis) lines.push(synopsis, "");
    for (const scene of chapter.scenes) {
      lines.push(`### ${scene.title}`, "");
      const body = scene.body.replace(/\s+$/u, "");
      lines.push(body, "");
    }
  }
  return `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

export async function bookToDocx(book: BookExport): Promise<Uint8Array> {
  const children: Paragraph[] = [new Paragraph({ text: book.title, heading: HeadingLevel.TITLE })];
  for (const chapter of book.chapters) {
    children.push(new Paragraph({ text: chapter.title, heading: HeadingLevel.HEADING_1 }));
    const synopsis = chapter.synopsis.trim();
    if (synopsis) {
      children.push(new Paragraph({ children: [new TextRun({ text: synopsis, italics: true })] }));
    }
    for (const scene of chapter.scenes) {
      children.push(new Paragraph({ text: scene.title, heading: HeadingLevel.HEADING_2 }));
      const paragraphs = scene.body.split(/\n{2,}/u);
      for (const paragraph of paragraphs) {
        const text = paragraph.replace(/\s+/g, " ").trim();
        if (text) children.push(new Paragraph({ text }));
      }
    }
  }
  const document = new Document({ sections: [{ children }] });
  const blob = await Packer.toBlob(document);
  return new Uint8Array(await blob.arrayBuffer());
}
