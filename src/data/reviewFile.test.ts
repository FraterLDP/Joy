import { describe, expect, it } from "vitest";
import { normalizeCanonProposals, normalizePlotProposals } from "./reviewFile";

describe("saved review lists", () => {
  it("keeps a canon card and drops a broken one", () => {
    const cards = normalizeCanonProposals([
      {
        key: "ada",
        name: "Ada Voss",
        entryType: "character",
        aliases: ["Ada"],
        summary: "A healer.",
        fields: [{ key: "role", label: "Role", value: "Healer", sources: ["Chapter 1"] }],
        sources: ["Chapter 1"],
        sample: "Ada Voss waited.",
        count: 4,
        existingId: null,
      },
      { name: "" },
      "nope",
    ]);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.name).toBe("Ada Voss");
    expect(cards[0]?.count).toBe(4);
    expect(cards[0]?.fields[0]?.value).toBe("Healer");
  });

  it("keeps a plot draft", () => {
    const cards = normalizePlotProposals([
      {
        key: "court",
        title: "The court",
        pov: "Ada",
        goal: "Speak",
        conflict: "Silence",
        tags: ["Ada"],
        chapterId: "c1",
        chapterTitle: "Chapter 1",
        plotline: "Main",
      },
    ]);
    expect(cards.map((card) => card.title)).toEqual(["The court"]);
  });
});
