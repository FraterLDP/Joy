import { describe, expect, it } from "vitest";
import { extractCandidates, repeatedNewNames, readManuscript } from "./extract";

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

it("hears a name after said, and keeps a title with the surname", () => {
  const found = names("Then she said Brigid. Brigid waited. Mr. Bennet sat. Mr. Bennet rose.");
  expect(found).toContain("Brigid");
  expect(found).toContain("Mr. Bennet");
  expect(found).not.toContain("Bennet");
});

it("folds a short form into the longer name", () => {
  const found = extractCandidates(
    "Sreng mac Del rode. Sreng mac Del sang. Sreng waited. Sreng laughed.",
  );
  const sreng = found.find((candidate) => candidate.name === "Sreng mac Del");
  expect(sreng?.aliases).toContain("Sreng");
  expect(found.some((candidate) => candidate.name === "Sreng")).toBe(false);
});

it("finds a place after a preposition, a land word, and a gazetteer, and drops a one-off", () => {
  const { places } = readManuscript([
    {
      title: "Chapter 1",
      body: "They rode to Glenmora. Glenmora was wet. The Black River rose. The Black River fell. She was in London. London was loud. Bo went to Paris once.",
    },
  ]);
  expect(places.map((place) => place.name)).toEqual(
    expect.arrayContaining(["Glenmora", "Black River", "London"]),
  );
  expect(places.map((place) => place.name)).not.toContain("Paris");
});

it("records who shares a scene and who is seen first and last", () => {
  const reading = readManuscript([
    {
      title: "Chapter 1",
      body: "Ada met Bo in the hall.\n\n***\n\nAda walked on.",
    },
    { title: "Chapter 2", body: "Ada met Bo again by the gate." },
  ]);
  expect(reading.appearances.find((item) => item.name === "Ada")).toMatchObject({
    first: "Chapter 1",
    last: "Chapter 2",
  });
  expect(
    reading.scenes.some(
      (scene) => scene.characters.includes("Ada") && scene.characters.includes("Bo"),
    ),
  ).toBe(true);
  expect(reading.links).toEqual([expect.objectContaining({ left: "Ada", right: "Bo", count: 2 })]);
});

it("leaves Hope, God and Sunday out, and any word the writer has set aside", () => {
  const builtIn = readManuscript([
    {
      title: "Chapter 1",
      body: "Hope said nothing. Hope waited. God said it. God said it again. Sunday came. Sunday came again. Ada met Ada.",
    },
  ]);
  expect(builtIn.characters.map((candidate) => candidate.name)).toEqual(["Ada"]);
  const reading = readManuscript(
    [{ title: "Chapter 1", body: "Fortune said nothing. Fortune waited. Ada met Ada." }],
    [],
    ["Fortune"],
  );
  expect(reading.characters.map((candidate) => candidate.name)).toEqual(["Ada"]);
});

describe("names that keep returning", () => {
  const text = [
    "“You're late,” she said. You're always late. You're never sorry.",
    "The boats came in. The boats went out. The tide turned. They waited. They slept. They woke.",
    "Eleven boats. Eleven ropes. Eleven lamps. Rope burned her hands. Rope is cruel. Rope and the rope again.",
    "Maeve came to Lugh's Quay. Maeve left Lugh's Quay. Maeve missed Lugh's Quay.",
    "Who cared? Who would? Who could? Your turn. Your boat. Your fault.",
  ].join("\n\n");

  it("offers people and places, and never ordinary words", () => {
    expect(repeatedNewNames(text, [])).toEqual([
      { name: "Lugh's Quay", entryType: "place" },
      { name: "Maeve", entryType: "character" },
    ]);
  });

  it("waits for a third mention, and skips known or set-aside names", () => {
    expect(repeatedNewNames("Ada came. Ada left.", [])).toEqual([]);
    expect(repeatedNewNames("Ada came. Ada left. Ada waited.", [])).toEqual([
      { name: "Ada", entryType: "character" },
    ]);
    const known = [{ id: "1", name: "Maeve Doyle", aliases: [] }];
    expect(repeatedNewNames(text, known, ["Lugh's Quay"])).toEqual([]);
  });

  it("quotes a whole sentence as the sample", () => {
    const maeve = extractCandidates(text).find((item) => item.name === "Maeve");
    expect(maeve?.sample).toBe("Maeve came to Lugh's Quay.");
  });
});
