import mammoth from "mammoth";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  bookToDocx,
  bookToEpub,
  bookToMarkdown,
  bookToPdf,
  defaultManuscript,
  onlyChapter,
} from "./exportBook";
import { layoutPrint } from "./printBook";
import { readProse } from "./manuscriptText";
import { scriptToPdf } from "./scriptPdf";
import { findNotes, notesPage, numberNotes } from "./sourceNotes";
import type { BookExport } from "./types";

const book: BookExport = {
  title: "Tides",
  chapters: [
    {
      title: "The moon",
      synopsis: "",
      scenes: [
        {
          title: "Pull",
          body: "Water rises twice a day.^\\[Smith, *Sea* (1990), p. 4.\\] It falls^[see \\[1\\]] too.",
        },
      ],
    },
    { title: "The shore", synopsis: "", scenes: [{ title: "Sand", body: "Sand moves.^[Lee.]" }] },
  ],
};

describe("numbered notes", () => {
  it("finds a note with or without Markdown's backslashes, and leaves an open one alone", () => {
    expect(findNotes(book.chapters[0]!.scenes[0]!.body).map((note) => note.text)).toEqual([
      "Smith, *Sea* (1990), p. 4.",
      "see \\[1\\]",
    ]);
    expect(findNotes("a^[never closed\n\nNext ] line")).toEqual([]);
    expect(findNotes("x^[] y [z]")).toEqual([]);
  });

  it("numbers them through the book and lists them under their chapters", () => {
    const { notes, book: marked } = numberNotes(book);
    expect(notes.map((note) => note.number)).toEqual([1, 2, 3]);
    const runs = readProse(marked.chapters[0]!.scenes[0]!.body)[0]!.runs;
    expect(runs.map((run) => run.note ?? run.text)).toEqual([
      "Water rises twice a day.",
      1,
      " It falls",
      2,
      " too.",
    ]);
    const page = readProse(notesPage(notes));
    expect(page.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "paragraph",
      "heading",
      "paragraph",
    ]);
  });

  it("links each number and its note in the ebook", () => {
    const text = new TextDecoder().decode(bookToEpub(book));
    expect(text).toContain(`href="notes.xhtml#note-1" id="from-1">1</a></sup>`);
    expect(text).toContain(`id="note-3"><a href="chapter-2.xhtml#from-3">3.</a> Lee.</p>`);
    expect(text).toContain("<em>Sea</em>");
    expect(text).not.toMatch(/[\uE000\uE001]/u);
  });

  it("makes real footnotes in Word", async () => {
    const buffer = Buffer.from(await bookToDocx(book));
    const { value } = await mammoth.convertToHtml({ buffer });
    expect(value).toMatch(/rises twice a day\.<sup><a href="#footnote-1"/);
    expect(value).toContain("Smith, <em>Sea</em> (1990), p. 4.");
  });

  it("prints a Notes section, and keeps the notes where they are in Markdown", async () => {
    const options = { ...defaultManuscript, print: { trim: "6x9" as const } };
    const layout = layoutPrint(
      numberNotes(book).book,
      { ...options, notes: notesPage(numberNotes(book).notes) },
      (text, size) => text.length * size * 0.5,
    );
    expect(layout.sheets.map((sheet) => sheet.title)).toContain("Notes");
    for (const chosen of [options, defaultManuscript]) {
      const pdf = await PDFDocument.load(await bookToPdf(book, chosen));
      expect(pdf.getPageCount()).toBeGreaterThan(1);
    }
    expect(bookToMarkdown(book)).toContain("^[Lee.]");
  });

  it("leaves a book with no notes as it was", () => {
    const plain = onlyChapter(book, 5);
    expect(plain).toBe(book);
    expect(onlyChapter(book, 1)).toMatchObject({ title: "The shore", chapters: [{ title: "" }] });
    const none = { ...book, chapters: [] };
    expect(numberNotes(none).book).toBe(none);
  });
});

it("draws a script as Letter pages, and names a character it cannot print", async () => {
  const script = (body: string): BookExport => ({
    title: "Low Water",
    chapters: [{ title: "Act 1", synopsis: "", scenes: [{ title: "1", body }] }],
  });
  const options = { ...defaultManuscript, penName: "Ada Quill", contact: "Agent\nada@example.com" };
  const pdf = await PDFDocument.load(
    await scriptToPdf(script("INT. A - DAY\n\nJUNE\n\nHi—“you”."), options),
  );
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  await expect(scriptToPdf(script("雪"), options)).rejects.toThrow("cannot display “雪”");
});
