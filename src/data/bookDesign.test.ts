import { describe, expect, it } from "vitest";
import {
  BOOK_LOOKS,
  chapterHeading,
  countChapters,
  dropCapOf,
  matchingLook,
  numberWord,
  readDesign,
  type BookDesign,
} from "./bookDesign";
import { epubChapter, type ManuscriptOptions } from "./exportBook";
import { layoutPrint, type PrintSheet } from "./printBook";
import type { BookExport } from "./types";

const classic = BOOK_LOOKS[0]!.design;
const measure = (text: string, size: number) => text.length * size * 0.45;

function options(design: Partial<BookDesign>): ManuscriptOptions {
  return {
    penName: "A. Writer",
    sceneBreaks: true,
    chapterHeadings: true,
    frontMatter: true,
    print: { trim: "5x8" },
    design: { ...classic, ...design },
  };
}

/** Paragraphs of every length, so page breaks land in every kind of place. */
function book(seed: number): BookExport {
  const words = (count: number) =>
    `The ${Array.from({ length: count }, (_, index) => `harbor${index}`).join(" ")}.`;
  const scene = (at: number) => ({
    title: "",
    body: Array.from({ length: 14 }, (_, index) => words(((index + at) * 7 + seed) % 60)).join(
      "\n\n",
    ),
  });
  return {
    title: "Lantern",
    chapters: ["Prologue", "The Harbor", "Chapter 2"].map((title, at) => ({
      title,
      synopsis: "",
      scenes: [scene(at), scene(at + 3)],
    })),
  };
}

function text(sheet: PrintSheet) {
  return sheet.lines.filter((line) => line.paragraph !== undefined && line.paragraph > 0);
}

describe("book design", () => {
  it("never strands one line of a paragraph at the edge of a page", () => {
    for (let seed = 0; seed < 25; seed += 1) {
      for (const look of BOOK_LOOKS) {
        const { sheets } = layoutPrint(book(seed), options(look.design), measure);
        const lengths = new Map<number, number>();
        for (const line of sheets.flatMap(text)) {
          lengths.set(line.paragraph!, (lengths.get(line.paragraph!) ?? 0) + 1);
        }
        for (const sheet of sheets) {
          const lines = text(sheet);
          for (const edge of [lines[0], lines.at(-1)]) {
            if (!edge || lengths.get(edge.paragraph!)! < 2) continue;
            const here = lines.filter((line) => line.paragraph === edge.paragraph).length;
            expect(here, `${look.id}, seed ${seed}`).toBeGreaterThan(1);
          }
          expect(sheet.lines.at(-1)?.ornament, "a break at the foot of a page").toBeUndefined();
        }
      }
    }
  });

  it("marks a white-space break that a page break would hide", () => {
    let marked = 0;
    for (let seed = 0; seed < 60; seed += 1) {
      const { sheets } = layoutPrint(book(seed), options({ sceneBreak: "space" }), measure);
      for (const { lines } of sheets) {
        for (const edge of [lines[0], lines.at(-1)]) expect(edge?.silent).not.toBe(true);
        marked += lines.filter((line) => line.text === "* * *").length;
      }
    }
    expect(marked).toBeGreaterThan(0);
  });

  it("lists every chapter on the contents page with the page it is on", () => {
    const { sheets } = layoutPrint(
      book(1),
      { ...options({ contents: true }), matter: { about: "Lives by the sea.", dedication: "Ada" } },
      measure,
    );
    const contents = sheets.find((sheet) => sheet.title === "Contents")!;
    const rows = contents.lines.filter((line) => line.end);
    expect(rows.map((line) => line.text)).toEqual([
      "Prologue",
      "The Harbor",
      "Chapter 2",
      "About the author",
    ]);
    for (const row of rows) {
      const page = sheets[Number(row.end) - 1]!;
      expect(page.kind).toBe("opener");
      expect(page.title).toBe(row.text);
    }
  });

  it("puts the copyright behind the title page and the dedication on the right", () => {
    const { sheets } = layoutPrint(
      book(1),
      { ...options({}), matter: { copyright: "Copyright 2026.", dedication: "For Ada." } },
      measure,
    );
    expect(sheets.slice(0, 3).map((sheet) => sheet.title)).toEqual([
      "Lantern",
      "Copyright",
      "Dedication",
    ]);
    expect(sheets[1]?.lines.at(-1)?.text).toBe("Copyright 2026.");
  });

  it("starts chapters on the next page when asked", () => {
    const count = (chapterStart: "right" | "next") =>
      layoutPrint(book(2), options({ chapterStart }), measure).sheets.filter(
        (sheet) => sheet.kind === "blank",
      ).length;
    expect(count("next")).toBeLessThan(count("right"));
  });

  it("numbers chapters without counting a prologue or repeating a number", () => {
    expect(countChapters(["Prologue", "One", "Interlude", "The Sea"])).toEqual([null, 1, null, 2]);
    const design = { ...classic, chapterNumber: "chapter" as const };
    expect(chapterHeading(design, "The Sea", 4)).toEqual({
      number: "Chapter Four",
      title: "The Sea",
    });
    expect(chapterHeading(design, "Chapter 4", 4).title).toBe("");
    expect(chapterHeading(design, "Chapter 5", 4).title).toBe("Chapter 5");
    expect(chapterHeading(design, "Prologue", null)).toEqual({ number: "", title: "Prologue" });
    expect([13, 20, 42].map(numberWord)).toEqual(["Thirteen", "Twenty", "Forty-two"]);
  });

  it("enlarges the letter and not a dash or a number", () => {
    expect(dropCapOf("“You are late.”")).toBe("“Y");
    expect(dropCapOf("Élan")).toBe("É");
    expect(dropCapOf("— late")).toBe("");
    expect(dropCapOf("1914 was")).toBe("");
  });

  it("reads a damaged design without trusting it", () => {
    const read = readDesign({ bodySize: 900, folio: "sideways", header: "chapter", spacing: "x" });
    expect(read).toEqual({ ...classic, bodySize: 20, header: "chapter" });
    expect(readDesign(null)).toBeUndefined();
    for (const look of BOOK_LOOKS) {
      expect(readDesign(look.design)).toEqual(look.design);
      expect(matchingLook(look.design, look.bodyFont, look.headingFont)).toBe(look);
    }
  });

  it("gives the ebook the same opening and break, with nothing left to fetch", () => {
    const page = epubChapter(
      {
        title: "Lantern",
        chapters: [
          {
            title: "The Sea",
            synopsis: "",
            scenes: [
              { title: "", body: "Ada *waited* there." },
              { title: "", body: "Night." },
            ],
          },
        ],
      },
      options({ chapterNumber: "word", sceneBreak: "leaves" }),
    );
    expect(page).toContain('<p class="number">One</p><h1>The Sea</h1>');
    expect(page).toContain('<span class="drop">A</span>da <em>waited</em> there.');
    expect(page).toMatch(/<p class="break"><img src="data:image\/svg\+xml;base64,/);
    expect(page).not.toMatch(/(?:src|url)[=(]"(?!data:)/);
    expect(page).toContain("font-size: 1em");
  });
});
