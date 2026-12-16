import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { epubPackageIssues } from "./epubPackage";
import {
  applyPreset,
  bookToDocx,
  bookToEpub,
  bookToMarkdown,
  bookToPdf,
  COMPILE_PRESETS,
  exportFileName,
} from "./exportBook";
import type { BookExport } from "./types";

const book: BookExport = {
  title: "Lantern Glass",
  chapters: [
    {
      title: "Chapter 1",
      synopsis: "A quiet opening.",
      scenes: [{ title: "Scene 1", body: "The harbor was quiet.\n\nShe kept walking." }],
    },
  ],
};

describe("bookToMarkdown", () => {
  it("nests chapters and scenes under the book title", () => {
    const markdown = bookToMarkdown(book);
    expect(markdown.startsWith("# Lantern Glass\n")).toBe(true);
    expect(markdown).toContain("## Chapter 1");
    expect(markdown).toContain("A quiet opening.");
    expect(markdown).toContain("### Scene 1");
    expect(markdown).toContain("The harbor was quiet.");
    expect(markdown.endsWith("\n")).toBe(true);
  });
});

describe("manuscript options", () => {
  it("adds a pen name, chapter headings, and scene breaks without leaving the machine", async () => {
    const withTwo = {
      ...book,
      chapters: [
        {
          ...book.chapters[0]!,
          scenes: [
            book.chapters[0]!.scenes[0]!,
            { title: "Scene 2", body: "Then the lamp went out." },
          ],
        },
      ],
    };
    const markdown = bookToMarkdown(withTwo, {
      penName: "A. Writer",
      sceneBreaks: true,
      chapterHeadings: true,
      frontMatter: true,
    });
    expect(markdown).toContain("by A. Writer");
    expect(markdown).toContain("## Chapter 1");
    expect(markdown).toContain("\n#\n");
    expect(markdown).not.toContain("### Scene 1");
    const pdf = await bookToPdf(withTwo, {
      penName: "A. Writer",
      sceneBreaks: true,
      chapterHeadings: true,
      frontMatter: true,
    });
    const pdfText = await firstPageText(pdf);
    expect(pdfText).toContain("The harbor was quiet.");
    expect(pdfText).toContain("by A. Writer");
    const epub = bookToEpub(withTwo, {
      penName: "A. Writer",
      sceneBreaks: false,
      chapterHeadings: true,
      frontMatter: true,
    });
    expect(epub[0]).toBe(0x50);
    const epubText = new TextDecoder().decode(epub);
    expect(epubText).toContain("application/epub+zip");
    expect(epubText).toContain("The harbor was quiet.");
    expect(epubText).toContain('properties="nav"');
    expect(epubText).toContain('href="chapter-1.xhtml"');
    expect(epubText).toContain('property="dcterms:modified"');
  });
});

async function firstPageText(bytes: Uint8Array) {
  const task = getDocument({ data: bytes, useSystemFonts: false, disableFontFace: true });
  try {
    const document = await task.promise;
    const content = await (await document.getPage(1)).getTextContent();
    return content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ");
  } finally {
    await task.destroy();
  }
}

it("keeps Windows line breaks in the manuscript and punctuation in the PDF", async () => {
  const multiLine = {
    title: "Café",
    chapters: [
      {
        title: "Chapter 1",
        synopsis: "",
        scenes: [
          { title: "Scene 1", body: "“Café,” she said—then left.\r\nFirst line\r\nSecond line." },
        ],
      },
    ],
  };
  expect(bookToMarkdown(multiLine)).toContain("First line\nSecond line.");
  expect(await firstPageText(await bookToPdf(multiLine))).toContain("“Café,” she said—then left.");
});

it("uses Windows-safe export names", () => {
  expect(exportFileName("A Book: A Story?", "docx")).toBe("A Book  A Story.docx");
  expect(exportFileName("CON", "pdf")).toBe("_CON.pdf");
  expect(exportFileName("...", "md")).toBe("book.md");
});

describe("compile presets", () => {
  it("adds front and back pages and a preset's scene break without a network call", async () => {
    const preset = applyPreset(
      COMPILE_PRESETS.find((item) => item.id === "ebook")!,
      {
        penName: "A. Writer",
        sceneBreaks: false,
        chapterHeadings: true,
        frontMatter: false,
      },
    );
    const options = {
      ...preset,
      matter: {
        dedication: "For Ada.",
        copyright: "Copyright 2026.",
        acknowledgments: "Thanks to the harbor.",
        about: "Writes at night.",
      },
    };
    const withTwo = {
      ...book,
      chapters: [
        {
          ...book.chapters[0]!,
          scenes: [
            book.chapters[0]!.scenes[0]!,
            { title: "Scene 2", body: "Then the lamp went out." },
          ],
        },
      ],
    };
    const markdown = bookToMarkdown(withTwo, options);
    expect(markdown).toContain("by A. Writer");
    expect(markdown.indexOf("## Dedication")).toBeLessThan(markdown.indexOf("## Chapter 1"));
    expect(markdown).toContain("For Ada.");
    expect(markdown).toContain("Copyright 2026.");
    expect(markdown.indexOf("## Acknowledgments")).toBeGreaterThan(
      markdown.indexOf("She kept walking."),
    );
    expect(markdown).toContain("Writes at night.");
    expect(markdown).toContain("* * *");
    expect(markdown).not.toContain("### Scene 1");
    const print = applyPreset(
      COMPILE_PRESETS.find((item) => item.id === "print")!,
      options,
    );
    const pdf = await bookToPdf(withTwo, { ...print, matter: options.matter });
    const task = getDocument({ data: pdf, useSystemFonts: false, disableFontFace: true });
    try {
      const document = await task.promise;
      expect(document.numPages).toBeGreaterThan(1);
      const first = await (await document.getPage(1)).getViewport({ scale: 1 });
      expect(Math.round(first.width)).toBe(432);
      expect(Math.round(first.height)).toBe(648);
    } finally {
      await task.destroy();
    }
    const epubBytes = bookToEpub(withTwo, {
      ...options,
      matter: { ...options.matter, alsoBy: "Other books." },
    });
    const epub = new TextDecoder().decode(epubBytes);
    expect(epub).toContain("Dedication");
    expect(epub).toContain("About the author");
    expect(epub).toContain("Also by");
    expect(epub).toContain("Other books.");
    expect(epub).toContain('epub:type="bodymatter chapter"');
    expect(epubPackageIssues(epubBytes)).toEqual([]);
  });
});

describe("bookToDocx", () => {
  it("builds a docx package on this computer", async () => {
    const bytes = await bookToDocx(book);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.byteLength).toBeGreaterThan(100);
  });
});
