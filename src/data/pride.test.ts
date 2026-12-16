import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readManuscript } from "./extract";
import { splitManuscript } from "./importText";

/**
 * Pride and Prejudice, Project Gutenberg eBook 1342. Public domain.
 * The file is the text the import panel would read: splitManuscript, then the rules.
 */
const book = splitManuscript(
  readFileSync(new URL("./fixtures/pride-and-prejudice.txt", import.meta.url), "utf8"),
).filter((chapter) => !chapter.frontMatter);

function fold(name: string): string {
  return name.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
}

function score(found: string[], expected: string[]) {
  const got = new Set(found.map(fold));
  const want = new Set(expected.map(fold));
  let hit = 0;
  for (const name of want) if (got.has(name)) hit += 1;
  return {
    precision: got.size ? hit / got.size : 1,
    recall: want.size ? hit / want.size : 1,
    found: [...got],
    missed: [...want].filter((name) => !got.has(name)),
    extra: [...got].filter((name) => !want.has(name)),
  };
}

describe("Pride and Prejudice through the import rules", () => {
  it("matches a hand-checked chapter for names mentioned at least twice", () => {
    const chapter = book.find((item) => item.title === "Chapter I");
    if (!chapter) throw new Error("Chapter I was not split from the book.");
    const reading = readManuscript([chapter]);
    // Named at least twice in Chapter I, read by hand. One-mention names
    // (Jane, Lydia, Sir William, Lady Lucas, Mr. Morris, England) are left out on purpose.
    const people = score(
      reading.characters.map((candidate) => candidate.name),
      ["Mr. Bennet", "Mrs. Long", "Mr. Bingley", "Lizzy"],
    );
    const places = score(
      reading.places.map((candidate) => candidate.name),
      ["Netherfield Park"],
    );
    expect(people).toMatchObject({ precision: 1, recall: 1, missed: [], extra: [] });
    expect(places).toMatchObject({ precision: 1, recall: 1, missed: [], extra: [] });
  });

  it("reads the whole book without a network call, quickly enough for a desk", () => {
    const started = performance.now();
    const reading = readManuscript(
      book.map((chapter) => ({ title: chapter.title, body: chapter.body })),
    );
    const elapsed = performance.now() - started;
    expect(book.length).toBeGreaterThan(50);
    expect(reading.characters.length).toBeGreaterThan(10);
    expect(reading.places.some((place) => place.name === "Netherfield Park")).toBe(true);
    expect(reading.characters.some((candidate) => candidate.name === "Mr. Bennet")).toBe(true);
    expect(elapsed).toBeLessThan(8_000);
    console.log(
      `Pride and Prejudice: ${book.length} chapters, ${reading.characters.length} people, ${reading.places.length} places, ${reading.links.length} bonds, ${elapsed.toFixed(0)} ms`,
    );
  });
});
