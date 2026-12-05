import { describe, expect, it } from "vitest";
import { bookToDocx, bookToEpub, bookToMarkdown, bookToPdf } from "./exportBook";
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
  it("adds a pen name, chapter headings, and scene breaks without leaving the machine", () => {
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
    const pdf = bookToPdf(withTwo, {
      penName: "A. Writer",
      sceneBreaks: true,
      chapterHeadings: true,
      frontMatter: true,
    });
    const text = new TextDecoder().decode(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("The harbor was quiet.");
    expect(text).toContain("by A. Writer");
    const epub = bookToEpub(withTwo, {
      penName: "A. Writer",
      sceneBreaks: false,
      chapterHeadings: true,
      frontMatter: true,
    });
    expect(epub[0]).toBe(0x50);
    expect(new TextDecoder().decode(epub)).toContain("application/epub+zip");
    expect(new TextDecoder().decode(epub)).toContain("The harbor was quiet.");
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
