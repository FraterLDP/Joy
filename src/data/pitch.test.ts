import { expect, it } from "vitest";
import { normalizeCompile } from "./compile";
import { pitchLength, queryDraft, synopsisDraft } from "./pitch";

it("measures a page and starts the letter from what is known", () => {
  const guide = { from: 2, to: 3 };
  expect(pitchLength(guide, "")).toBe("2 to 3 words is usual.");
  expect(pitchLength(guide, "one")).toMatch(/^1 word\. .*room for more/);
  expect(pitchLength(guide, "one two")).toMatch(/good length/);
  expect(pitchLength(guide, "a b c d")).toMatch(/needs a cut/);
  expect(synopsisDraft([{ synopsis: " A. " }, { synopsis: "" }, { synopsis: "B." }])).toBe(
    "A.\n\nB.",
  );
  const letter = queryDraft({ title: "Salt", words: 81_600, blurb: "A boat.", penName: "" });
  expect(letter).toContain("SALT is a [kind of book], complete at 82,000 words.");
  expect(letter).toContain("A boat.");
  expect(letter).toContain("[Your name]");
});

it("keeps the pages with the book's publishing choices", () => {
  const kept = normalizeCompile({ books: { b: { blurb: "A boat.", query: " " }, c: {} } });
  expect(kept.books.b?.blurb).toBe("A boat.");
  expect(kept.books.b).not.toHaveProperty("query");
  expect(kept.books.c).toBeUndefined();
});
