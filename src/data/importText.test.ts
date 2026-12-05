import { describe, expect, it } from "vitest";
import { splitManuscript } from "./importText";

describe("splitManuscript", () => {
  it("splits markdown headings and chapter lines into chapters", () => {
    const text = "# Harbor\n\nA start.\n\n## The market\n\nNoise.\n\nChapter 3: Night\n\nQuiet.";
    const chapters = splitManuscript(text);
    expect(chapters.map((chapter) => chapter.title)).toEqual([
      "Harbor",
      "The market",
      "Chapter 3: Night",
    ]);
    expect(chapters[0]?.body).toContain("A start.");
    expect(chapters[2]?.body).toContain("Quiet.");
  });

  it("keeps a heading-free file as one opening", () => {
    expect(splitManuscript("Just a page of prose.").map((chapter) => chapter.title)).toEqual([
      "Opening",
    ]);
  });
});
