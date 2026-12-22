import { describe, expect, it } from "vitest";
import { PDFDict, PDFDocument, PDFName } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import JSZip from "jszip";
import { layoutPrint } from "./printBook";
import { epubPackageIssues, readStoredZip } from "./epubPackage";
import {
  applyPreset,
  bookToDocx,
  bookToEpub,
  bookToMarkdown,
  bookToPdf,
  COMPILE_PRESETS,
  defaultManuscript,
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
    expect(markdown).not.toContain("A quiet opening.");
    expect(bookToMarkdown(book, { ...defaultManuscript, synopses: true })).toContain(
      "A quiet opening.",
    );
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

describe("book fonts", () => {
  const options = {
    penName: "A. Writer",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    print: { trim: "5x8" as const },
  };
  const marked: BookExport = {
    title: "Café",
    chapters: [
      {
        title: "Chapter 1",
        synopsis: "",
        scenes: [{ title: "Scene", body: "“Café,” she *kept* walking—then **left**." }],
      },
    ],
  };

  it("embeds Literata and Source Sans 3 in the print PDF and the EPUB", async () => {
    const pdf = await bookToPdf(marked, options);
    const names = (await embeddedFontNames(pdf)).join(" ");
    expect(names).toContain("Literata-Regular");
    expect(names).toContain("Literata-Italic");
    expect(names).toContain("Literata-Bold");
    expect(names).toContain("SourceSans3-Regular");
    expect(await firstPageText(pdf)).toContain("Café");
    const epub = bookToEpub(marked, options);
    expect(epubPackageIssues(epub)).toEqual([]);
    const files = readStoredZip(epub);
    const opf = textOf(files, "OEBPS/content.opf");
    const css = textOf(files, "OEBPS/style.css");
    const chapter = textOf(files, "OEBPS/chapter-1.xhtml");
    expect(opf).toContain('media-type="font/woff"');
    expect(opf).toContain('href="fonts/literata-400.woff"');
    expect(opf).toContain('href="fonts/literata-400i.woff"');
    expect(opf).toContain('href="fonts/source-sans-3-400.woff"');
    expect(css).toContain('font-family: "Literata"');
    expect(css).toContain('font-family: "Source Sans 3"');
    expect(chapter).toContain("<em>kept</em>");
    expect(chapter).toContain("<strong>left</strong>");
    const woff = files.find((file) => file.name === "OEBPS/fonts/literata-400.woff");
    expect(woff?.data[0]).toBe(0x77);
    expect(woff?.data[1]).toBe(0x4f);
    expect(woff?.data[2]).toBe(0x46);
    expect(woff?.data[3]).toBe(0x46);
    expect(textOf(files, "OEBPS/fonts/literata-license.txt")).toContain("SIL Open Font License");
  });

  it("embeds the face the writer chose", async () => {
    const chosen = { ...options, bodyFont: "eb-garamond", headingFont: "dejavu" };
    const names = (await embeddedFontNames(await bookToPdf(marked, chosen))).join(" ");
    expect(names).toContain("EBGaramond-Regular");
    expect(names).toContain("EBGaramond-Italic");
    expect(names).toContain("DejaVuSansMono");
    expect(names).not.toContain("Literata");
    const files = readStoredZip(bookToEpub(marked, chosen));
    const paths = files.map((file) => file.name);
    expect(paths).toContain("OEBPS/fonts/eb-garamond-400.woff");
    expect(paths).toContain("OEBPS/fonts/dejavu-400.woff");
    expect(paths).not.toContain("OEBPS/fonts/literata-400.woff");
    expect(textOf(files, "OEBPS/fonts/dejavu-license.txt")).toContain("Bitstream");
    expect(epubPackageIssues(bookToEpub(marked, chosen))).toEqual([]);
  });

  it("keeps the manuscript page on the proof face", async () => {
    const names = (
      await embeddedFontNames(
        await bookToPdf(book, {
          penName: "",
          sceneBreaks: false,
          chapterHeadings: true,
          frontMatter: false,
          bodyFont: "literata",
        }),
      )
    ).join(" ");
    expect(names).toContain("DejaVuSansMono");
    expect(names).not.toContain("Literata");
  });
});

async function embeddedFontNames(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes);
  const names = new Set<string>();
  for (const page of pdf.getPages()) {
    const fonts = page.node
      .lookupMaybe(PDFName.of("Resources"), PDFDict)
      ?.lookupMaybe(PDFName.of("Font"), PDFDict);
    if (!fonts) continue;
    for (const [key] of fonts.entries()) {
      const font = fonts.lookup(key);
      if (!(font instanceof PDFDict)) continue;
      const base = font.lookup(PDFName.of("BaseFont"));
      if (base)
        names.add(
          base
            .toString()
            .replace(/^\//, "")
            .replace(/^[A-Z]{6}\+/, ""),
        );
    }
  }
  return [...names];
}

function textOf(files: { name: string; data: Uint8Array }[], name: string): string {
  const file = files.find((item) => item.name === name);
  return file ? new TextDecoder().decode(file.data) : "";
}

describe("bookToDocx", () => {
  it("builds a docx package on this computer", async () => {
    const bytes = await bookToDocx(book);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.byteLength).toBeGreaterThan(100);
  });
});

describe("what the writer saw is what the export says", () => {
  // As the writing page saves it: escaped marks, entities, a quote, and a break.
  const marked: BookExport = {
    title: "Marks",
    chapters: [
      {
        title: "One",
        synopsis: "SECRET PLAN",
        scenes: [
          {
            title: "S",
            body: "Smith &amp; Sons sold *The Wren* for **5** \\* 3.\n\n> A letter.\n\n\\* \\* \\*\n\nAfter.",
          },
        ],
      },
    ],
  };
  const letter = { ...defaultManuscript, sceneBreaks: true };

  it("keeps italics in Word and leaves no Markdown behind", async () => {
    const zip = await JSZip.loadAsync(await bookToDocx(marked, letter));
    const xml = await zip.file("word/document.xml")!.async("string");
    const words = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((match) => match[1]).join("|");
    expect(words).toContain("Smith &amp; Sons sold |The Wren| for |5| * 3.");
    expect(words).not.toMatch(/amp;amp|\\|&gt;|SECRET/);
    const wren = xml.split("<w:r>").find((run) => run.includes("The Wren"));
    expect(wren).toContain("<w:i/>");
  });

  it("does the same in the ebook and both PDFs", async () => {
    const epub = new TextDecoder().decode(bookToEpub(marked, letter));
    expect(epub).toContain(
      "<p>Smith &amp; Sons sold <em>The Wren</em> for <strong>5</strong> * 3.</p>",
    );
    expect(epub).toContain("<blockquote>\n<p>A letter.</p>\n</blockquote>");
    expect(epub).not.toContain("SECRET");
    const page = await firstPageText(await bookToPdf(marked, letter));
    expect(page).toContain("Smith & Sons sold The Wren for 5 * 3.");
    expect(page).not.toMatch(/amp;|\\|SECRET/);
  });

  it("indents every print paragraph but the first after a break", () => {
    const layout = layoutPrint(
      {
        title: "P",
        chapters: [
          { title: "One", synopsis: "", scenes: [{ title: "S", body: "A.\n\nB.\n\n***\n\nC." }] },
        ],
      },
      { ...letter, print: { trim: "6x9" } },
      (text, size) => text.length * size * 0.5,
    );
    const lines = layout.sheets.flatMap((sheet) => sheet.lines);
    const inset = (text: string) => lines.find((line) => line.text === text)?.inset;
    expect(inset("A.")).toBe(0);
    expect(inset("B.")).toBeGreaterThan(0);
    expect(inset("C.")).toBe(0);
  });
});
