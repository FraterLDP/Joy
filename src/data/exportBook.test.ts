import { describe, expect, it } from "vitest";
import { bookToDocx, bookToMarkdown } from "./exportBook";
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

describe("bookToDocx", () => {
  it("builds a docx package on this computer", async () => {
    const bytes = await bookToDocx(book);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes.byteLength).toBeGreaterThan(100);
  });
});
