import { describe, expect, it } from "vitest";
import { typewriterDelta } from "./typewriter";

describe("typewriter scrolling", () => {
  it("scrolls the caret toward the middle of the pane", () => {
    expect(typewriterDelta(0, 0, 400)).toBe(-200);
    expect(typewriterDelta(200, 0, 400)).toBe(0);
    expect(typewriterDelta(500, 100, 200)).toBe(300);
    expect(typewriterDelta(10, 0, 0)).toBe(0);
  });
});
