import { describe, expect, it } from "vitest";
import { countWords, sessionDelta } from "./words";

describe("countWords", () => {
  it("counts words and keeps an apostrophe inside a word", () => {
    expect(countWords("Hello, world.")).toBe(2);
    expect(countWords("the cat's whisker")).toBe(3);
    expect(countWords("")).toBe(0);
    expect(countWords("—")).toBe(0);
    expect(countWords("# Heading\n\nstill two")).toBe(3);
  });
});

describe("sessionDelta", () => {
  it("sums the change since each scene was opened", () => {
    expect(sessionDelta({ a: 10, b: 4 }, { a: 15, b: 4 })).toBe(5);
    expect(sessionDelta({ a: 10 }, { a: 8 })).toBe(-2);
  });
});
