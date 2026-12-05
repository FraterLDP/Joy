import { describe, expect, it } from "vitest";
import { focusComplete, lastLine, repeatedNewNames, type FocusSession } from "./focus";

const session = (end: FocusSession["end"], target: number): FocusSession => ({
  mode: "drafting",
  end,
  target,
  startedWords: 100,
  startedAt: 0,
});

describe("focus", () => {
  it("ends on words, pages, or a timer, and waits for the button otherwise", () => {
    expect(focusComplete(session("words", 50), 160, 0)).toBe(true);
    expect(focusComplete(session("words", 50), 120, 0)).toBe(false);
    expect(focusComplete(session("pages", 1), 100 + 250, 0)).toBe(true);
    expect(focusComplete(session("timer", 5), 100, 5 * 60_000)).toBe(true);
    expect(focusComplete(session("manual", 1), 9999, 999999)).toBe(false);
  });

  it("reads the last written line and offers a name only after it repeats", () => {
    expect(lastLine("First.\n\nShe kept the lamp.")).toBe("She kept the lamp.");
    expect(repeatedNewNames("Ada came. Ada left. Ada waited.", [])).toEqual(["Ada"]);
    expect(
      repeatedNewNames("Ada came. Ada left.", [{ id: "1", name: "Ada", aliases: [] }]),
    ).toEqual([]);
  });
});
