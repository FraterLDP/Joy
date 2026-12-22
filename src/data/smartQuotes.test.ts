import { describe, expect, it } from "vitest";
import { smartCharacter } from "./smartQuotes";

function type(text: string): string {
  let page = "";
  for (const typed of text) {
    const change = smartCharacter(page, typed);
    page = change ? page.slice(0, page.length - change.back) + change.text : page + typed;
  }
  return page;
}

describe("curly quotes while typing", () => {
  it("opens and closes speech, and speech inside speech", () => {
    expect(type(`"Wait," she said. "He said 'no' twice."`)).toBe(
      "“Wait,” she said. “He said ‘no’ twice.”",
    );
    expect(type(`"'No,' he said," she told us.`)).toBe("“‘No,’ he said,” she told us.");
  });
  it("uses apostrophes in and before words", () => {
    expect(type("Don't. The dogs' bowls. 'Tis the '90s, get 'em now.")).toBe(
      "Don’t. The dogs’ bowls. ’Tis the ’90s, get ’em now.",
    );
  });
  it("makes a long dash, and knows broken speech from new speech", () => {
    expect(type(`"Wait--" The door--"Run!"`)).toBe("“Wait—” The door—“Run!”");
    expect(type("--")).toBe("--");
    expect(type("a---")).toBe("a—-");
  });
});
