import { describe, expect, it } from "vitest";
import { problemReport } from "./problemReport";

describe("problemReport", () => {
  it("holds what the writer typed and facts about the app, and nothing else", () => {
    const text = problemReport("  The page went blank.  ", {
      version: "0.1.1",
      edition: "classic",
      system: "Windows",
      window: "1280 × 840",
      online: false,
    });
    expect(text).toBe(
      [
        "Joy problem report",
        "",
        "What happened:",
        "The page went blank.",
        "",
        "Joy 0.1.1, classic edition",
        "System: Windows",
        "Window: 1280 × 840",
        "Online: no",
      ].join("\n"),
    );
  });
});
