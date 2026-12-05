import { describe, expect, it } from "vitest";
import { stripNoteMarkup } from "./notes";

describe("stripNoteMarkup", () => {
  it("removes margin-note wrappers and leaves the sentence", () => {
    const markdown =
      'She crossed <span data-note-id="n1" class="note-anchor">the harbor</span> at dawn.';
    expect(stripNoteMarkup(markdown)).toBe("She crossed the harbor at dawn.");
  });
});
