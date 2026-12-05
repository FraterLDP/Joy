import { describe, expect, it } from "vitest";
import { proseDiff } from "./proseDiff";

describe("proseDiff", () => {
  it("marks removed words on the left and added words on the right", () => {
    const { left, right } = proseDiff("The harbor was quiet.", "The harbor was bright.");
    expect(left.some((piece) => piece.kind === "del" && piece.text.includes("quiet"))).toBe(true);
    expect(right.some((piece) => piece.kind === "add" && piece.text.includes("bright"))).toBe(true);
    expect(left.some((piece) => piece.kind === "same" && piece.text.includes("harbor"))).toBe(true);
  });
});
