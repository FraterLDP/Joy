import { describe, expect, it } from "vitest";
import { findMentions, mentionedIn } from "./mentions";

const entries = [
  { id: "ada", name: "Ada Voss", aliases: ["Ada"] },
  { id: "harbor", name: "Harbor", aliases: ["Old Harbor"] },
];

describe("findMentions", () => {
  it("prefers the longer name and keeps word boundaries", () => {
    const hits = findMentions("Ada Voss waited. Ada smiled. The harbor was quiet.", entries);
    expect(hits.map((hit) => hit.text)).toEqual(["Ada Voss", "Ada", "harbor"]);
    expect(hits[0]?.entryId).toBe("ada");
    expect(hits[2]?.entryId).toBe("harbor");
  });

  it("does not match inside another word or a one-letter alias", () => {
    const hits = findMentions("Harborlight and A stood by.", [
      { id: "h", name: "Harbor", aliases: [] },
      { id: "a", name: "A", aliases: [] },
    ]);
    expect(hits).toEqual([]);
  });
});

describe("mentionedIn", () => {
  it("lists other documents that use the name", () => {
    const docs = [
      { id: "scene", title: "Arrival", kind: "scene", body: "Ada Voss saw the harbor." },
      { id: "ada", title: "Ada Voss", kind: "canon", body: "She keeps her own page." },
    ];
    expect(mentionedIn("ada", docs, entries).map((doc) => doc.id)).toEqual(["scene"]);
    expect(mentionedIn("harbor", docs, entries).map((doc) => doc.id)).toEqual(["scene"]);
  });
});
