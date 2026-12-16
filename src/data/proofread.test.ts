import { beforeAll, describe, expect, it } from "vitest";
import { buildIgnoredSet, normalizeDictionary, proofreadText } from "./proofread";
import { loadSpellchecker, type Spellchecker } from "./spellcheck";

let spell: Spellchecker;

beforeAll(async () => {
  spell = await loadSpellchecker();
});

describe("live proofreading engine", () => {
  it("flags likely misspellings and suggests corrections preserving case", () => {
    const issues = proofreadText("She will recieve teh letter tomorrow.", spell);
    expect(issues.map((item) => [item.kind, item.word])).toEqual([
      ["spelling", "recieve"],
      ["spelling", "teh"],
    ]);
    expect(spell.suggest("recieve")[0]).toBe("receive");
    expect(spell.suggest("Recieve")[0]).toBe("Receive");
    expect(spell.suggest("teh")[0]).toBe("the");
    expect(spell.suggest("dont")[0]).toBe("don't");
  });

  it("handles curly apostrophes, hyphenated compounds, and common dialogue punctuation cleanly", () => {
    const prose =
      '"Wait..." she couldn’t hold the well-worn lantern; it cost 1,250 coins. Why?! "Go on…"';
    expect(proofreadText(prose, spell)).toEqual([]);
  });

  it("reuses punctuation rules and produces non-overlapping underline ranges", () => {
    const text = "Wait ,Maeve;we left.She stayed.";
    const issues = proofreadText(text, spell, buildIgnoredSet(["Maeve"]));
    expect(
      issues.map((item) => [item.kind, item.replaceFrom, item.replaceTo, item.replacement]),
    ).toEqual([
      ["punctuation", 4, 5, ""],
      ["punctuation", 6, 6, " "],
      ["punctuation", 12, 12, " "],
      ["punctuation", 20, 20, " "],
    ]);
    for (let i = 1; i < issues.length; i += 1) {
      expect(issues[i]!.from).toBeGreaterThanOrEqual(issues[i - 1]!.to);
    }
  });

  it("ignores fictional names in the project dictionary and canon entries, including possessives", () => {
    const before = proofreadText("Zyrathian lifted Zyrathian’s staff near Veldris.", spell);
    expect(before.map((item) => item.word)).toEqual(["Zyrathian", "Zyrathian’s", "Veldris"]);

    const ignored = buildIgnoredSet(normalizeDictionary(["Zyrathian", "zyrathian"]), [
      { id: "p1", name: "Veldris", aliases: ["Sunken Veldris"] },
    ]);
    expect(
      proofreadText("Zyrathian lifted Zyrathian’s staff near Veldris.", spell, ignored),
    ).toEqual([]);
  });

  it("offers a period at the end of sentence-like prose", () => {
    const sentence = "She carried the letter home";
    expect(proofreadText(sentence + " ", null, undefined, undefined, true)).toEqual([
      expect.objectContaining({
        kind: "punctuation",
        word: "home",
        replaceFrom: sentence.length,
        replaceTo: sentence.length,
        replacement: ".",
      }),
    ]);
    for (const text of [
      "She left",
      sentence + ".",
      sentence + "!",
      sentence + "...",
      sentence + ":",
    ]) {
      expect(proofreadText(text, null, undefined, undefined, true)).toEqual([]);
    }
  });

  it("does not flag URLs or email addresses", () => {
    expect(
      proofreadText(
        "See https://example.org/zyrathian or mail writer@zyrathian.test today.",
        spell,
      ),
    ).toEqual([]);
  });
});
