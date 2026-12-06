import { describe, expect, it } from "vitest";
import { mergedEntryScope, planEntryMerge } from "./mergeCanon";
import type { CanonEntry, WorldBundle } from "./worldTypes";

function entry(id: string, title: string, overrides?: Partial<CanonEntry>): CanonEntry {
  return {
    id,
    title,
    entryType: "character",
    aliases: [],
    tags: [],
    fields: [],
    progressions: [],
    links: [],
    created: "",
    updated: "",
    body: "",
    secret: false,
    spoilerLevel: 0,
    ...overrides,
  };
}

describe("Wiki entry merge", () => {
  it("combines content and rewires canon, map, timeline, and bond references", () => {
    const field = { key: "role", label: "Role", secret: false, spoilerLevel: 0 };
    const world: WorldBundle = {
      entries: [
        entry("a", "Maeve", { body: "Maeve was a scout.", fields: [{ ...field, value: "Scout" }] }),
        entry("b", "Maeve’s", {
          aliases: ["Mave"],
          body: "  She guarded the pass.",
          fields: [{ ...field, value: "Guardian", secret: true }],
          secret: true,
          spoilerLevel: 2,
          links: [
            { targetId: "a", label: "Self" },
            { targetId: "c", label: "Ally" },
          ],
        }),
        entry("c", "Bran", { links: [{ targetId: "b", label: "Ally" }] }),
      ],
      templates: [],
      calendars: [],
      maps: [
        {
          id: "m",
          title: "Pass",
          parentId: null,
          imageName: null,
          layers: [],
          regions: [],
          pins: [
            { id: "p", x: 0, y: 0, layerId: "l", entryId: "b", childMapId: null, label: "Camp" },
          ],
        },
      ],
      timelines: [
        {
          id: "t",
          title: "Journey",
          calendarId: "cal",
          events: [
            {
              id: "e",
              title: "Crossing",
              year: 2,
              month: 1,
              day: 1,
              entryIds: ["a", "b"],
              mapId: null,
              pinId: null,
              summary: "",
            },
          ],
        },
      ],
      graphs: [
        {
          id: "g",
          title: "Allies",
          kind: "family",
          nodes: [
            { id: "n-a", entryId: "a", x: 1, y: 1 },
            { id: "n-b", entryId: "b", x: 2, y: 2 },
            { id: "n-c", entryId: "c", x: 3, y: 3 },
          ],
          edges: [{ id: "edge", source: "n-b", target: "n-c", label: "Ally" }],
        },
      ],
    };
    const plan = planEntryMerge(world, "a", ["a", "b"]);
    expect(plan.merged).toMatchObject({
      id: "a",
      title: "Maeve",
      aliases: ["Maeve’s", "Mave"],
      secret: true,
      spoilerLevel: 2,
      body: "Maeve was a scout.\n\n  She guarded the pass.",
      fields: [{ ...field, value: "Scout · Guardian", secret: true }],
      links: [{ targetId: "c", label: "Ally" }],
    });
    expect(plan.removed).toEqual(new Set(["b"]));
    expect(plan.linkedEntries[0]?.links[0]?.targetId).toBe("a");
    expect(plan.maps[0]?.pins[0]?.entryId).toBe("a");
    expect(plan.timelines[0]?.events[0]?.entryIds).toEqual(["a"]);
    expect(plan.graphs[0]?.nodes.map((node) => node.id)).toEqual(["n-a", "n-c"]);
    expect(plan.graphs[0]?.edges[0]?.source).toBe("n-a");
    const retried = planEntryMerge(
      { ...world, entries: [plan.merged, ...world.entries.slice(1)] },
      "a",
      ["a", "b"],
    );
    expect(retried.merged).toEqual(plan.merged);
  });

  it("keeps merged entries out of restricted AI context unless all sources were allowed", () => {
    expect(mergedEntryScope(["a", "c"], "a", new Set(["b"]))).toEqual(["c"]);
    expect(mergedEntryScope(["a", "b", "c"], "a", new Set(["b"]))).toEqual(["a", "c"]);
    expect(mergedEntryScope(null, "a", new Set(["b"]))).toBeNull();
  });
});
