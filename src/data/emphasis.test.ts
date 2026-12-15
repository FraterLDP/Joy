import { describe, expect, it } from "vitest";
import { emphasisRuns } from "./emphasis";

describe("emphasis", () => {
  it("turns editor marks into italic, bold, and both", () => {
    expect(emphasisRuns("She *kept* walking and **then** *stopped*.")).toEqual([
      { text: "She ", bold: false, italic: false },
      { text: "kept", bold: false, italic: true },
      { text: " walking and ", bold: false, italic: false },
      { text: "then", bold: true, italic: false },
      { text: " ", bold: false, italic: false },
      { text: "stopped", bold: false, italic: true },
      { text: ".", bold: false, italic: false },
    ]);
    expect(emphasisRuns("***both***")).toEqual([{ text: "both", bold: true, italic: true }]);
    expect(emphasisRuns("A _quiet_ line.")).toEqual([
      { text: "A ", bold: false, italic: false },
      { text: "quiet", bold: false, italic: true },
      { text: " line.", bold: false, italic: false },
    ]);
  });
});
