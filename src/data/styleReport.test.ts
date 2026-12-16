import { describe, expect, it } from "vitest";
import { countStyle, flesch, styleReport } from "./styleReport";

describe("style report", () => {
  it("scores Flesch-Kincaid from words, sentences, and syllables", () => {
    const score = flesch(100, 5, 150);
    expect(score?.ease).toBe(59.6);
    expect(score?.grade).toBe(9.9);
    expect(flesch(0, 1, 1)).toBeNull();
  });

  it("counts adverbs, filter words, a long sentence, and dialogue", () => {
    const text = [
      "She walked quietly and then quietly again.",
      "The family looked on.",
      "She felt the cold and saw the lamp.",
      `${"word ".repeat(42)}end.`,
      `“The harbor was quiet,” she said. The road was empty.`,
    ].join(" ");
    const counts = countStyle(text);
    expect(counts.adverbs.find((hit) => hit.text === "quietly")?.count).toBe(2);
    expect(counts.adverbs.some((hit) => hit.text === "family")).toBe(false);
    expect(counts.filterWords.map((hit) => hit.text).sort()).toEqual(["felt", "looked", "saw"]);
    expect(counts.longSentences).toHaveLength(1);
    expect(counts.longSentences[0]?.words).toBeGreaterThanOrEqual(40);
    expect(counts.dialogueRatio).toBeGreaterThan(0);
    expect(counts.dialogueRatio).toBeLessThan(1);
    expect(counts.fleschEase).not.toBeNull();
  });

  it("flags a repeated phrase and an overused word, per chapter and for the book", () => {
    const line = "The harbor lamp kept burning through the night.";
    const report = styleReport([
      { title: "One", text: `${line} ${line} ${line} ${line}` },
      { title: "Two", text: "A short road." },
    ]);
    expect(report.chapters[0]?.counts.phrases.some((hit) => hit.count >= 3)).toBe(true);
    expect(report.chapters[0]?.counts.overused.some((hit) => hit.text === "harbor")).toBe(true);
    expect(report.chapters[1]?.counts.words).toBe(3);
    expect(report.book.words).toBe(report.chapters[0]!.counts.words + 3);
  });

  it("counts an empty chapter as nothing", () => {
    const counts = countStyle("   ");
    expect(counts.words).toBe(0);
    expect(counts.fleschEase).toBeNull();
    expect(counts.longSentences).toEqual([]);
  });
});
