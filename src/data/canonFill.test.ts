import { describe, expect, it } from "vitest";
import {
  applyToEntry,
  chaptersInOrder,
  chunkChapters,
  dismissName,
  entryFromProposal,
  extractJson,
  fillQuestion,
  matchExisting,
  mergeProposals,
  normalizeType,
  parseProposals,
  restoreDismissed,
  retype,
  scanForNames,
  withoutDismissed,
} from "./canonFill";
import { fieldsFor } from "./templates";
import type { NodeMeta } from "./types";
import type { CanonEntry } from "./worldTypes";

const node = (
  id: string,
  kind: string,
  parentId: string | null,
  order: number,
  title = id,
): NodeMeta => ({ id, kind, title, parentId, order, wordCount: 0, path: "" });

function entry(partial: Partial<CanonEntry> & { title: string }): CanonEntry {
  return {
    id: partial.id ?? partial.title.toLowerCase(),
    entryType: partial.entryType ?? "character",
    title: partial.title,
    aliases: partial.aliases ?? [],
    tags: [],
    secret: false,
    spoilerLevel: 0,
    fields: partial.fields ?? fieldsFor(partial.entryType ?? "character", []),
    progressions: [],
    links: [],
    body: partial.body ?? "",
    created: "2026-01-01",
    updated: "2026-01-01",
  };
}

describe("reading the manuscript already in the project", () => {
  const nodes = [
    node("s", "series", null, 0),
    node("b2", "book", "s", 1, "Inquest"),
    node("b1", "book", "s", 0, "Nemeton"),
    node("c2", "chapter", "b1", 1, "Chapter Two"),
    node("c1", "chapter", "b1", 0, "Chapter One"),
    node("c3", "chapter", "b2", 0, "Inquest One"),
    node("c4", "chapter", "b1", 2, "Empty chapter"),
    node("x2", "scene", "c1", 1),
    node("x1", "scene", "c1", 0),
    node("x3", "scene", "c2", 0),
    node("x4", "scene", "c3", 0),
  ];
  const bodies = new Map([
    ["x1", "Caelen rode north."],
    ["x2", "Lugh waited."],
    ["x3", "Ubara spoke."],
    ["x4", "Bres fell."],
  ]);

  it("keeps reading order across books, chapters and scenes and skips empty chapters", () => {
    const all = chaptersInOrder(nodes, bodies, null);
    expect(all.map((chapter) => chapter.chapterTitle)).toEqual([
      "Chapter One",
      "Chapter Two",
      "Inquest One",
    ]);
    expect(all[0]?.text).toBe("Caelen rode north.\n\nLugh waited.");
  });

  it("reads one book when one is chosen", () => {
    expect(chaptersInOrder(nodes, bodies, "b2").map((chapter) => chapter.chapterId)).toEqual([
      "c3",
    ]);
  });

  it("cuts long chapters on paragraph breaks and labels the parts", () => {
    const text = Array.from(
      { length: 10 },
      (_, index) => `Paragraph ${index} ${"word ".repeat(40)}`,
    ).join("\n\n");
    const chunks = chunkChapters(
      [{ chapterId: "c", chapterTitle: "One", bookId: "b", bookTitle: "B", text }],
      600,
    );
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.text.length <= 600)).toBe(true);
    expect(chunks.every((chunk) => chunk.parts === chunks.length)).toBe(true);
    expect(chunks.map((chunk) => chunk.text).join("\n\n")).toBe(text);
  });

  it("splits a paragraph that is longer than a part", () => {
    const text = "word ".repeat(500).trim();
    const chunks = chunkChapters(
      [{ chapterId: "c", chapterTitle: "One", bookId: "b", bookTitle: "B", text }],
      600,
    );
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((chunk) => chunk.text.length <= 600)).toBe(true);
  });
});

describe("reading the model's answer", () => {
  it("reads a fenced JSON answer with chatter around it", () => {
    const raw =
      'Here you go:\n```json\n{"entries":[{"name":"Caelen","type":"character","aliases":["the Bard"],"summary":"A bard.","fields":{"role":"Bard","fear":"n/a"}}]}\n```\nHope that helps.';
    const { proposals, problem } = parseProposals(raw, [], "Chapter One");
    expect(problem).toBeNull();
    expect(proposals).toHaveLength(1);
    const caelen = proposals[0]!;
    expect(caelen.name).toBe("Caelen");
    expect(caelen.aliases).toEqual(["the Bard"]);
    expect(caelen.fields.find((field) => field.key === "role")).toMatchObject({
      value: "Bard",
      sources: ["Chapter One"],
    });
    expect(caelen.fields.find((field) => field.key === "fear")?.value).toBe("");
    expect(caelen.sources).toEqual(["Chapter One"]);
  });

  it("accepts a bare list, field labels, and type words the templates do not use", () => {
    const raw = JSON.stringify([
      {
        name: "Tara",
        type: "Location",
        fields: { Region: "The north", "Sense of the place": "Cold" },
      },
      { name: "The Fianna", type: "organization" },
      { name: "Gáe Bulg", type: "weapon" },
      { name: "Something", type: "weird" },
    ]);
    const { proposals } = parseProposals(raw, [], "Ch 1");
    expect(proposals.map((proposal) => [proposal.name, proposal.entryType])).toEqual([
      ["Tara", "place"],
      ["The Fianna", "faction"],
      ["Gáe Bulg", "item"],
      ["Something", "lore"],
    ]);
    expect(proposals[0]!.fields.find((field) => field.key === "sense")?.value).toBe("Cold");
  });

  it("keeps the complete cards from an answer that was cut off", () => {
    const raw =
      '{"entries":[{"name":"Lugh","type":"character"},{"name":"Dagda","type":"character"},{"name":"Morri';
    const { proposals, problem } = parseProposals(raw, [], "Ch 2");
    expect(problem).toBeNull();
    expect(proposals.map((proposal) => proposal.name)).toEqual(["Lugh", "Dagda"]);
  });

  it("repairs trailing commas", () => {
    expect(extractJson('{"entries":[{"name":"Bres",},]}')).toEqual({ entries: [{ name: "Bres" }] });
  });

  it("says plainly when the answer is not JSON, and skips cards without a name", () => {
    expect(parseProposals("I could not find anyone.", [], "Ch").problem).toMatch(/not readable/);
    expect(parseProposals('{"note":"nothing"}', [], "Ch").problem).toMatch(/no list/);
    expect(
      parseProposals('{"entries":[{"type":"character"},"x",null]}', [], "Ch").proposals,
    ).toEqual([]);
  });

  it("uses custom templates", () => {
    const templates = [
      { id: "t", name: "Ship", slug: "ship", fields: [{ key: "captain", label: "Captain" }] },
    ];
    expect(normalizeType("Ship", templates)).toBe("ship");
    const { proposals } = parseProposals(
      '[{"name":"Wave Rider","type":"ship","fields":{"captain":"Manannán"}}]',
      templates,
      "Ch",
    );
    expect(proposals[0]?.fields).toEqual([
      { key: "captain", label: "Captain", value: "Manannán", sources: ["Ch"] },
    ]);
    expect(fillQuestion(templates, [])).toContain("ship: captain (Captain)");
  });
});

describe("merging across chapters", () => {
  const first = parseProposals(
    '[{"name":"Caelen","type":"character","summary":"A bard.","fields":{"role":"Bard"}}]',
    [],
    "Chapter One",
  ).proposals;
  const second = parseProposals(
    '[{"name":"Caelen the Bard","aliases":["Caelen"],"type":"character","summary":"He fears the sea.","fields":{"role":"Singer","fear":"The sea"}}]',
    [],
    "Chapter Two",
  ).proposals;

  it("folds cards that share a name or alias, keeping the first value and both sources", () => {
    const merged = mergeProposals(first, second);
    expect(merged).toHaveLength(1);
    const card = merged[0]!;
    expect(card.name).toBe("Caelen");
    expect(card.aliases).toEqual(["Caelen the Bard"]);
    expect(card.fields.find((field) => field.key === "role")?.value).toBe("Bard");
    expect(card.fields.find((field) => field.key === "fear")).toMatchObject({
      value: "The sea",
      sources: ["Chapter Two"],
    });
    expect(card.summary).toBe("A bard. He fears the sea.");
    expect(card.sources).toEqual(["Chapter One", "Chapter Two"]);
    expect(card.count).toBe(2);
  });

  it("keeps a separate card for a different name", () => {
    const other = parseProposals('[{"name":"Lugh"}]', [], "Chapter Two").proposals;
    expect(mergeProposals(first, other)).toHaveLength(2);
  });

  it("points a card at an existing entry by title or alias, ignoring case and a leading The", () => {
    const entries = [entry({ id: "e1", title: "Caelen", aliases: ["Bard of Tara"] })];
    const found = matchExisting(
      [
        ...parseProposals('[{"name":"the bard of tara"}]', [], "Ch").proposals,
        ...parseProposals('[{"name":"Lugh"}]', [], "Ch").proposals,
      ],
      entries,
    );
    expect(found.map((proposal) => proposal.existingId)).toEqual(["e1", null]);
  });
});

describe("writing an accepted card", () => {
  const proposal = parseProposals(
    '[{"name":"Ubara","aliases":["The Seer"],"type":"character","summary":"A seer of the grove.","fields":{"role":"Seer","fear":"Fire"}}]',
    [],
    "Chapter Three",
  ).proposals[0]!;

  it("makes a new entry with the fields filled", () => {
    const made = entryFromProposal(proposal, [], "id-1", "now");
    expect(made).toMatchObject({
      id: "id-1",
      entryType: "character",
      title: "Ubara",
      aliases: ["The Seer"],
      body: "A seer of the grove.",
    });
    expect(made.fields.find((field) => field.key === "fear")?.value).toBe("Fire");
  });

  it("only fills empty fields on an existing entry and never replaces what the writer wrote", () => {
    const existing = entry({
      title: "Ubara",
      body: "My notes.",
      fields: fieldsFor("character", []).map((field) =>
        field.key === "role" ? { ...field, value: "Oracle" } : field,
      ),
    });
    const next = applyToEntry(existing, proposal, "later");
    expect(next.fields.find((field) => field.key === "role")?.value).toBe("Oracle");
    expect(next.fields.find((field) => field.key === "fear")?.value).toBe("Fire");
    expect(next.body).toBe("My notes.\n\nA seer of the grove.");
    expect(next.aliases).toEqual(["The Seer"]);
    expect(applyToEntry(next, proposal, "later").body).toBe(next.body);
  });

  it("carries matching fields when the type changes", () => {
    const place = retype(proposal, "place", []);
    expect(place.fields.map((field) => field.key)).toEqual(["region", "climate", "sense"]);
    const back = retype(place, "character", []);
    expect(back.fields.every((field) => field.value === "")).toBe(true);
  });
});

describe("set-aside names", () => {
  it("dismisses in lower case and restores ignoring case", () => {
    let dismissed = dismissName([], "Morrighan");
    dismissed = dismissName(dismissed, "MORRIGHAN");
    dismissed = dismissName(dismissed, "Pythia");
    expect(dismissed).toEqual(["morrighan", "pythia"]);
    expect(restoreDismissed(dismissed, ["Morrighan"])).toEqual(["pythia"]);
    expect(restoreDismissed(dismissed, dismissed)).toEqual([]);
  });

  it("hides dismissed names from every scan", () => {
    const proposals = parseProposals(
      '[{"name":"Morrighan"},{"name":"Samsara"}]',
      [],
      "Ch",
    ).proposals;
    expect(withoutDismissed(proposals, ["morrighan"]).map((item) => item.name)).toEqual([
      "Samsara",
    ]);
  });

  it("finds names without AI, skips set-aside ones, and lets the type be chosen", () => {
    const chapters = [
      {
        chapterId: "c1",
        chapterTitle: "Chapter One",
        bookId: "b",
        bookTitle: "B",
        text: "Caelen walked. Caelen sang. Pythia watched. Pythia said nothing.",
      },
      {
        chapterId: "c2",
        chapterTitle: "Chapter Two",
        bookId: "b",
        bookTitle: "B",
        text: "Arabella came. Arabella left. There she stood. There was rain, and there was mud. I’m sure. I’m tired. Perhaps. Perhaps not.",
      },
    ];
    const found = scanForNames(chapters, [], ["pythia"], [], "place");
    expect(found.map((item) => item.name).sort()).toEqual(["Arabella", "Caelen"]);
    expect(found.find((item) => item.name === "Arabella")?.sources).toEqual(["Chapter Two"]);
    expect(found.every((item) => item.entryType === "place")).toBe(true);
    expect(entryFromProposal(found[0]!, [], "x", "now").body).toMatch(/^First seen in Chapter/);
  });
});

it("uses a base name when an AI card is labeled with a possessive", () => {
  const { proposals } = parseProposals(
    JSON.stringify([{ name: "Maeve’s", type: "character", fields: { role: "Scout" } }]),
    [],
    "Chapter One",
  );
  expect(proposals).toMatchObject([{ name: "Maeve", key: "maeve" }]);
});
