import { describe, expect, it } from "vitest";
import { characterArcs, type ArcNode } from "./characterArc";

const nodes: ArcNode[] = [
  { id: "series", kind: "series", title: "Series", parentId: null, order: 0 },
  { id: "book", kind: "book", title: "Lantern", parentId: "series", order: 0 },
  { id: "ch-2", kind: "chapter", title: "Later", parentId: "book", order: 1 },
  { id: "ch-1", kind: "chapter", title: "Opening", parentId: "book", order: 0 },
  { id: "late", kind: "scene", title: "Road", parentId: "ch-2", order: 0 },
  { id: "early", kind: "scene", title: "Harbor", parentId: "ch-1", order: 0 },
  { id: "mid", kind: "scene", title: "Market", parentId: "ch-1", order: 1 },
];

describe("character arcs", () => {
  it("lists each scene a character appears in, in reading order, with progressions", () => {
    const arcs = characterArcs(
      nodes,
      [
        { id: "early", body: "Ada kept the lamp." },
        { id: "mid", body: "The market was loud." },
        { id: "late", body: "Ada was gone." },
      ],
      [
        {
          id: "ada",
          title: "Ada",
          aliases: [],
          entryType: "character",
          progressions: [{ fieldKey: "status", value: "missing", sceneId: "mid" }],
        },
        {
          id: "harbor",
          title: "Harbor",
          aliases: [],
          entryType: "place",
          progressions: [],
        },
      ],
    );
    expect(arcs).toHaveLength(1);
    expect(arcs[0]?.stops.map((stop) => stop.sceneId)).toEqual(["early", "mid", "late"]);
    expect(arcs[0]?.stops[0]).toMatchObject({
      chapterTitle: "Opening",
      bookTitle: "Lantern",
    });
    expect(arcs[0]?.stops[1]?.progressions).toEqual([{ fieldKey: "status", value: "missing" }]);
    expect(arcs[0]?.stops[2]?.progressions).toEqual([]);
  });

  it("counts a progression scene even when the name is not in the text", () => {
    const arcs = characterArcs(
      nodes,
      [{ id: "early", body: "The lamp stayed lit." }],
      [
        {
          id: "ada",
          title: "Ada",
          aliases: ["the keeper"],
          entryType: "character",
          progressions: [{ fieldKey: "role", value: "keeper", sceneId: "early" }],
        },
      ],
    );
    expect(arcs[0]?.stops).toHaveLength(1);
    expect(arcs[0]?.stops[0]?.sceneTitle).toBe("Harbor");
  });
});
