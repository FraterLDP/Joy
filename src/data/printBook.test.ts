import { describe, expect, it } from "vitest";
import { bookToEpub, bookToPdf } from "./exportBook";
import { gutterInches, layoutPrint } from "./printBook";
import type { BookExport } from "./types";

const book: BookExport = {
  title: "Lantern Glass",
  chapters: [
    {
      title: "Chapter 1",
      synopsis: "",
      scenes: [
        {
          title: "Harbor",
          body: Array.from({ length: 200 }, () => "The harbor was quiet.").join(" "),
        },
        { title: "Road", body: "Then the lamp went out." },
      ],
    },
    {
      title: "Chapter 2",
      synopsis: "",
      scenes: [{ title: "Night", body: "She kept the lamp." }],
    },
  ],
};

const measure = (text: string) => text.length * 6.6;

describe("print pages", () => {
  it("uses KDP's gutter table", () => {
    expect(gutterInches(24)).toBe(0.375);
    expect(gutterInches(150)).toBe(0.375);
    expect(gutterInches(151)).toBe(0.5);
    expect(gutterInches(301)).toBe(0.625);
    expect(gutterInches(501)).toBe(0.75);
    expect(gutterInches(701)).toBe(0.875);
    expect(gutterInches(3)).toBe(0.375);
  });

  it("starts each chapter on a right-hand page and skips numbers there", () => {
    const layout = layoutPrint(
      book,
      {
        penName: "A. Writer",
        sceneBreaks: true,
        chapterHeadings: true,
        frontMatter: true,
        print: { trim: "6x9" },
        interior: "novel",
        matter: {
          dedication: "For Ada.",
          copyright: "Copyright 2026.",
          acknowledgments: "",
          about: "",
        },
      },
      measure,
    );
    expect(layout.pageWidth).toBe(432);
    expect(layout.pageHeight).toBe(648);
    expect(layout.gutterIn).toBe(0.625);
    expect(layout.outsideIn).toBe(0.5);
    const openers = layout.sheets
      .map((sheet, index) => ({ page: index + 1, sheet }))
      .filter((item) => item.sheet.part === "chapter" && item.sheet.kind === "opener");
    expect(openers.every((item) => item.page % 2 === 1)).toBe(true);
    expect(openers.every((item) => item.sheet.number === null && item.sheet.header === "")).toBe(
      true,
    );
    expect(
      layout.sheets
        .filter((sheet) => sheet.kind === "blank")
        .every((sheet) => sheet.number === null),
    ).toBe(true);
    expect(layout.sheets.some((sheet) => sheet.header === "Lantern Glass")).toBe(true);
    const titles = openers.map((item) => item.sheet.lines.find((line) => line.text)?.text);
    expect(titles).toContain("Chapter 1");
    expect(titles).toContain("Chapter 2");
  });

  it("grows the page by the KDP bleed and keeps a 5 by 8 trim", async () => {
    const bled = layoutPrint(
      book,
      {
        penName: "",
        sceneBreaks: true,
        chapterHeadings: true,
        frontMatter: false,
        print: { trim: "5x8", bleed: true },
      },
      measure,
    );
    expect(bled.pageWidth).toBeCloseTo(5 * 72 + 9, 0);
    expect(bled.pageHeight).toBeCloseTo(8 * 72 + 18, 0);
    expect(bled.outsideIn).toBe(0.625);
    const pdf = await bookToPdf(book, {
      penName: "A. Writer",
      sceneBreaks: true,
      chapterHeadings: true,
      frontMatter: true,
      print: { trim: "5x8" },
    });
    expect(pdf[0]).toBe(0x25);
    expect(pdf.byteLength).toBeGreaterThan(500);
  });

  it("ships three plain interiors", () => {
    const novel = layoutPrint(
      book,
      {
        penName: "A. Writer",
        sceneBreaks: true,
        chapterHeadings: true,
        frontMatter: false,
        sceneBreakMark: "#",
        print: { trim: "6x9" },
        interior: "novel",
      },
      measure,
    );
    const compact = layoutPrint(
      book,
      {
        penName: "A. Writer",
        sceneBreaks: true,
        chapterHeadings: true,
        frontMatter: false,
        sceneBreakMark: "* * *",
        print: { trim: "6x9" },
        interior: "compact",
      },
      measure,
    );
    expect(novel.sheets.some((sheet) => sheet.lines.some((line) => line.text === "* * *"))).toBe(
      true,
    );
    expect(novel.sheets.some((sheet) => sheet.header === "Lantern Glass")).toBe(true);
    expect(compact.sheets.some((sheet) => sheet.lines.some((line) => line.text === "#"))).toBe(
      true,
    );
    expect(compact.sheets.every((sheet) => sheet.header === "")).toBe(true);
    const epub = new TextDecoder().decode(
      bookToEpub(book, {
        penName: "A. Writer",
        sceneBreaks: true,
        chapterHeadings: true,
        frontMatter: true,
        interior: "compact",
      }),
    );
    expect(epub).toContain("font-size: 10pt");
  });

  it("drops emphasis marks and keeps the words", () => {
    const layout = layoutPrint(
      {
        title: "Marks",
        chapters: [
          {
            title: "Chapter 1",
            synopsis: "",
            scenes: [{ title: "Scene", body: "She *kept* walking and **then** stopped." }],
          },
        ],
      },
      {
        penName: "",
        sceneBreaks: false,
        chapterHeadings: true,
        frontMatter: false,
        print: { trim: "6x9" },
      },
      (text) => text.length * 4,
    );
    const body = layout.sheets
      .flatMap((sheet) => sheet.lines)
      .filter((line) => line.role === "body");
    expect(body.map((line) => line.text).join(" ")).toBe("She kept walking and then stopped.");
    expect(
      body.some((line) => line.runs?.some((run) => run.italic && run.text.includes("kept"))),
    ).toBe(true);
    expect(
      body.some((line) => line.runs?.some((run) => run.bold && run.text.includes("then"))),
    ).toBe(true);
    expect(layout.sheets.some((sheet) => sheet.lines.some((line) => line.text.includes("*")))).toBe(
      false,
    );
  });
});
