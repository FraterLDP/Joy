import { describe, expect, it } from "vitest";
import { findContinuityIssues, type ContinuityEntry } from "./continuity";
import { readClaims, worldClaims } from "./descriptions";

const people = [
  { id: "ada", name: "Ada Voss", aliases: ["Ada"], person: true },
  { id: "bram", name: "Bram", aliases: [], person: true },
  { id: "harbor", name: "Harbor", aliases: [], person: false },
];
const said = (body: string) =>
  readClaims("s", body, people).map((claim) => `${claim.entryId} ${claim.trait} ${claim.said}`);

describe("reading descriptions", () => {
  it.each([
    ["Ada's green eyes narrowed.", "ada eyes green"],
    ["Ada Voss had dark blue eyes.", "ada eyes blue"],
    ["Ada’s eyes were a pale grey in that light.", "ada eyes grey"],
    ["Ada pushed back her long, black hair.", "ada hair black"],
    ["Bram was left-handed.", "bram hand left"],
    ["At the Harbor, Bram rubbed his blue-green eyes.", "bram eyes blue-green"],
  ])("%s", (body, claim) => {
    expect(said(body)).toEqual([claim]);
  });

  it.each([
    "Ada looked at Bram and his green eyes.",
    "Ada looked at him, his green eyes wide, and closed her own.",
    "Ada's sister had green eyes.",
    "Ada watched the girl push back her black hair.",
    "Ada nodded to Tomas, whose hair was red, and to his brown hair.",
    "Ada's eyes were not blue.",
    "Ada wore a wig over her black hair.",
    "The stranger had blue eyes and Ada hated him.",
    "Her eyes were green.",
    "Ada's eyes were red.",
    "Ada passed the black door and her eyes stung.",
  ])("says nothing about: %s", (body) => {
    expect(said(body)).toEqual([]);
  });

  it("reads World fields and notes", () => {
    const claims = worldClaims(
      "ada",
      [
        { key: "Eyes", value: "Hazel" },
        { key: "appearance", value: "Tall, red hair. Her brother has black hair." },
      ],
      "She is right-handed.",
    );
    expect(claims.map((claim) => `${claim.trait} ${claim.said}`)).toEqual([
      "eyes hazel",
      "hair red",
      "hand right",
    ]);
  });
});

describe("contradictions between books", () => {
  const entry = (more: Partial<ContinuityEntry> = {}): ContinuityEntry => ({
    id: "ada",
    title: "Ada Voss",
    aliases: ["Ada"],
    entryType: "character",
    fields: [],
    progressions: [],
    ...more,
  });
  const scenes = [
    { id: "s1", title: "The ferry", body: "Rain fell. Ada's *green* eyes hid nothing.", order: 1 },
    { id: "s2", title: "Home", body: "Ada opened her green eyes.", order: 2 },
    {
      id: "s3",
      title: "The trial",
      body: "He waited.\n\nAda had brown eyes. They shone.",
      order: 9,
    },
  ];
  scenes[0]!.body = "Rain fell. Ada's green eyes hid *nothing*.";
  const check = (item: ContinuityEntry, list = scenes) =>
    findContinuityIssues({ entries: [item], scenes: list, events: [], months: [] }, "warning");

  it("shows the two passages that disagree", () => {
    const found = check(entry());
    expect(found).toHaveLength(1);
    expect(found[0]!.summary).toBe(
      "Ada Voss's eyes are green in The ferry, but brown in The trial.",
    );
    expect(found[0]!.passages).toEqual([
      { sceneId: "s1", text: "Ada's green eyes hid nothing.", find: "Ada's green eyes" },
      { sceneId: "s3", text: "Ada had brown eyes.", find: "Ada had brown eyes" },
    ]);
  });

  it("lets World decide which one is wrong", () => {
    const found = check(entry({ body: "Brown eyes." }));
    expect(found.map((item) => item.sceneIds[0])).toEqual(["s1", "s2"]);
    expect(found[0]!.passages.map((item) => item.sceneId)).toEqual(["s1", "s3"]);
    const only = check(entry({ body: "Brown eyes." }), scenes.slice(0, 1));
    expect(only[0]!.passages[0]).toMatchObject({ sceneId: "", text: "Brown eyes." });
  });

  it("accepts a recorded change, greying hair, and near colors", () => {
    const step = { fieldKey: "eyes", value: "brown", sceneId: "s3" };
    expect(check(entry({ progressions: [step] }))).toEqual([]);
    const pair = (a: string, b: string) =>
      check(entry(), [
        { id: "a", title: "A", body: `Ada's ${a} shone.`, order: 1 },
        { id: "b", title: "B", body: `Ada's ${b} shone.`, order: 2 },
      ]);
    expect(pair("black hair", "silver hair")).toEqual([]);
    expect(pair("hazel eyes", "brown eyes")).toEqual([]);
    expect(pair("blond hair", "golden hair")).toEqual([]);
    expect(pair("black hair", "red hair")).toHaveLength(1);
  });

  it("quotes the death and the later mention", () => {
    const found = check(
      entry({ progressions: [{ fieldKey: "status", value: "dead", sceneId: "a" }] }),
      [
        { id: "a", title: "A", body: "Ada ran. Then Ada fell and was dead. Rain.", order: 1 },
        { id: "b", title: "B", body: "Morning came. “Eat,” said Ada.", order: 2 },
      ],
    );
    expect(found[0]!.passages.map((item) => item.text)).toEqual([
      "Then Ada fell and was dead.",
      "“Eat,” said Ada.",
    ]);
  });
});
