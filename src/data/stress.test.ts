import { describe, expect, it } from "vitest";
import { findMentions } from "./mentions";

describe("stress", () => {
  it("links names across a 120,000-word manuscript without a long pause", () => {
    const chapter = `${"stone ".repeat(3000)}\n`;
    const text = chapter.repeat(40);
    expect(text.trim().split(/\s+/).length).toBe(120_000);
    const entries = Array.from({ length: 300 }, (_, index) => ({
      id: `person-${index}`,
      name: index === 0 ? "Ada Voss" : `Person ${index}`,
      aliases: index === 0 ? ["Ada"] : [],
    }));
    const withNames = `${text}Ada Voss kept the lamp. Ada waited.`;
    const started = performance.now();
    const hits = findMentions(withNames, entries);
    const elapsed = performance.now() - started;
    expect(hits.map((hit) => hit.text)).toEqual(["Ada Voss", "Ada"]);
    expect(elapsed).toBeLessThan(250);
  });
});
