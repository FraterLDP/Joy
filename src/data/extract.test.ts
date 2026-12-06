import { describe, expect, it } from "vitest";
import { extractCandidates } from "./extract";

const names = (text: string) => extractCandidates(text).map((candidate) => candidate.name);

describe("extractCandidates", () => {
  it("counts repeated names, hears dialogue, and matches an alias", () => {
    const text =
      "Ada Voss crossed the harbor. Ada Voss waited. Ada said nothing. Ada said it again. Bo was there once.";
    const found = extractCandidates(text, [{ id: "ada", name: "Ada Voss", aliases: ["Ada"] }]);
    const ada = found.find((candidate) => candidate.name === "Ada");
    const full = found.find((candidate) => candidate.name === "Ada Voss");
    expect(ada?.kind).toBe("alias");
    expect(ada?.existingId).toBe("ada");
    expect(full?.count).toBeGreaterThanOrEqual(2);
    expect(found.some((candidate) => candidate.name === "Bo")).toBe(false);
  });

  it("skips common words and sentence starters", () => {
    const text = [
      '"You came back," she said. "If you stay, we eat." What now? There was no answer.',
      "We waited. You know how it is. If only. What else? There it was. We ran.",
      "The Goddess was silent. The Goddess was always silent. Then Maeve smiled at Maeve's reflection.",
      "Still, Maeve went to the grove. Still nothing. Whatever happened, Maeve stayed.",
    ].join("\n");
    const found = names(text);
    for (const word of ["You", "If", "What", "There", "We", "Goddess", "Still", "Whatever"]) {
      expect(found).not.toContain(word);
    }
    expect(found).toContain("Maeve");
    expect(found).not.toContain("Then Maeve");
  });

  it("drops a word that mostly opens sentences but keeps a name used mid-sentence", () => {
    const text =
      "Somewhere a bell rang. Somewhere the oak listened. She walked to Carn Dubh. They slept in Glenmora. Glenmora was wet. Rain fell on Glenmora.";
    const found = names(text);
    expect(found).not.toContain("Somewhere");
    expect(found).toContain("Glenmora");
  });

  it("keeps a sentence-opening name heard in dialogue or with a title", () => {
    const text =
      "Brigid said nothing. Brigid laughed. Lady Maeve rose. Lady Maeve sat. Lady waited.";
    const found = names(text);
    expect(found).toContain("Brigid");
    expect(found).toContain("Lady Maeve");
    expect(found).not.toContain("Lady");
  });
});

it("counts straight and curly possessives under one canonical name", () => {
  const text = "She saw Maeve’s horse and Maeve's cloak. They joined Maeve on the road.";
  expect(extractCandidates(text, [{ id: "m", name: "Maeve", aliases: [] }])).toMatchObject([
    { name: "Maeve", count: 3, kind: "alias", existingId: "m" },
  ]);
});

it("keeps apostrophes that are part of a name", () => {
  expect(names("She met O’Connor. He greeted O’Connor again.")).toContain("O’Connor");
});
