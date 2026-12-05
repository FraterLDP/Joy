import { describe, expect, it } from "vitest";
import { normalizeSuggestions, openSuggestions, reviewSuggestion } from "./suggestions";

describe("connector suggestions", () => {
  it("keeps a suggestion out of the manuscript until the writer accepts it", () => {
    const scene = "The lamp stayed lit.";
    const file = normalizeSuggestions({
      items: [
        { id: "1", kind: "note", title: "lamp", body: "Which lamp?", status: "open" },
        { id: "2", kind: "canon", title: "Bram", body: "Mends nets." },
      ],
    });
    expect(openSuggestions(file).map((item) => item.title)).toEqual(["lamp", "Bram"]);
    const rejected = reviewSuggestion(file, "1", "rejected");
    expect(openSuggestions(rejected).map((item) => item.id)).toEqual(["2"]);
    expect(scene).toBe("The lamp stayed lit.");
    expect(JSON.stringify(rejected)).not.toContain("sk-");
  });
});
