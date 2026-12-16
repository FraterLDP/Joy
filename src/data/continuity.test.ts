import { describe, expect, it } from "vitest";
import { starterMonths } from "./calendar";
import {
  booksForEntry,
  canonChanges,
  conflictsForScene,
  findContinuityIssues,
  readingOrder,
  type ContinuityEntry,
  type ContinuityScene,
} from "./continuity";

const ada: ContinuityEntry = {
  id: "ada",
  title: "Ada Voss",
  aliases: ["Ada"],
  entryType: "character",
  fields: [
    { key: "role", value: "Healer" },
    { key: "role", value: "Queen" },
  ],
  progressions: [{ fieldKey: "status", value: "dead", sceneId: "s1" }],
};

const scenes: ContinuityScene[] = [
  { id: "s1", title: "Death", body: "Ada Voss fell.", order: 1 },
  { id: "s2", title: "After", body: "Ada walked the harbor.", order: 2 },
];

describe("findContinuityIssues", () => {
  it("flags the starter contradictions and adds a suggestion only in proactive mode", () => {
    const harbor: ContinuityEntry = {
      id: "harbor",
      title: "Harbor",
      aliases: [],
      entryType: "place",
      fields: [],
      progressions: [
        { fieldKey: "name", value: "Harbor", sceneId: "s1" },
        { fieldKey: "name", value: "Haven", sceneId: "s2" },
      ],
    };
    const warning = findContinuityIssues(
      {
        entries: [ada, harbor],
        scenes: [
          { id: "s1", title: "Death", body: "Ada Voss fell.", order: 1 },
          { id: "s2", title: "After", body: "Ada walked the Harbour toward Harbor.", order: 2 },
        ],
        events: [
          { id: "e2", title: "Later", date: { year: 2, month: 1, day: 1 } },
          { id: "e1", title: "Earlier", date: { year: 1, month: 1, day: 1 } },
        ],
        months: starterMonths(),
      },
      "warning",
    );
    expect(warning.map((item) => item.type).sort()).toEqual(
      ["after-death", "conflicting-attribute", "out-of-order", "progression", "spelling"].sort(),
    );
    expect(warning.every((item) => item.suggestion === undefined)).toBe(true);
    const proactive = findContinuityIssues(
      {
        entries: [ada],
        scenes,
        events: [],
        months: starterMonths(),
      },
      "proactive",
    );
    expect(proactive.find((item) => item.type === "after-death")?.suggestion).toContain("memory");
  });

  it("treats a later chapter as later even when its scene order is smaller", () => {
    const nodes = [
      { id: "series", parentId: null, order: 0 },
      { id: "book", parentId: "series", order: 0 },
      { id: "ch1", parentId: "book", order: 0 },
      { id: "ch2", parentId: "book", order: 1 },
      { id: "early", parentId: "ch1", order: 5 },
      { id: "death", parentId: "ch2", order: 0 },
    ];
    const ranks = readingOrder(nodes);
    expect(ranks.get("early")).toBeLessThan(ranks.get("death") ?? 0);
    const issues = findContinuityIssues(
      {
        entries: [
          {
            ...ada,
            progressions: [{ fieldKey: "status", value: "dead", sceneId: "death" }],
          },
        ],
        scenes: [
          {
            id: "early",
            title: "Chapter 1",
            body: "Ada Voss lived.",
            order: ranks.get("early") ?? 0,
          },
          {
            id: "death",
            title: "Chapter 2",
            body: "Ada Voss died.",
            order: ranks.get("death") ?? 0,
          },
        ],
        events: [],
        months: starterMonths(),
      },
      "warning",
    );
    expect(issues.some((item) => item.type === "after-death")).toBe(false);

    const reversed = findContinuityIssues(
      {
        entries: [
          {
            ...ada,
            progressions: [{ fieldKey: "status", value: "dead", sceneId: "early" }],
          },
        ],
        scenes: [
          {
            id: "early",
            title: "Chapter 1",
            body: "Ada Voss died.",
            order: ranks.get("early") ?? 0,
          },
          {
            id: "death",
            title: "Chapter 2",
            body: "Ada Voss was remembered.",
            order: ranks.get("death") ?? 0,
          },
        ],
        events: [],
        months: starterMonths(),
      },
      "warning",
    );
    expect(reversed.some((item) => item.type === "after-death")).toBe(true);
  });
});

describe("canon changes and the shared bible", () => {
  it("lists names that appear or disappear between two versions", () => {
    const entries = [
      { id: "ada", name: "Ada Voss", aliases: ["Ada"] },
      { id: "bo", name: "Bo", aliases: [] },
    ];
    const changes = canonChanges("Ada waited.", "Bo waited.", entries);
    expect(changes.added).toEqual(["Bo"]);
    expect(changes.removed).toEqual(["Ada Voss"]);
  });

  it("flags an open continuity conflict that touches the newer scene", () => {
    expect(
      conflictsForScene(
        [
          {
            sceneIds: ["s2"],
            status: "open",
            summary: "Ada is mentioned in After after they die.",
          },
          { sceneIds: ["s1"], status: "open", summary: "An earlier scene." },
          { sceneIds: ["s2"], status: "ignored", summary: "Set aside." },
        ],
        "s2",
      ),
    ).toEqual(["Ada is mentioned in After after they die."]);
  });

  it("reports every book that mentions an entry", () => {
    const books = booksForEntry(
      "ada",
      [
        { bookTitle: "Harbor", title: "One", body: "Ada Voss left." },
        { bookTitle: "Inland", title: "Two", body: "No one came." },
      ],
      [{ id: "ada", name: "Ada Voss", aliases: [] }],
    );
    expect(books).toEqual(["Harbor"]);
  });
});
