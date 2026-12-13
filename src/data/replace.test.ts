import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { countsByScene, findInScenes, replaceRanges, sameMatch, type TextMatch } from "./replace";
import type { NodeMeta } from "./types";

const nodes: NodeMeta[] = [
  {
    id: "book-1",
    kind: "book",
    title: "Book 1",
    parentId: "series",
    order: 0,
    wordCount: 0,
    path: "",
  },
  {
    id: "book-2",
    kind: "book",
    title: "Book 2",
    parentId: "series",
    order: 1,
    wordCount: 0,
    path: "",
  },
  {
    id: "ch-1",
    kind: "chapter",
    title: "Chapter 1",
    parentId: "book-1",
    order: 0,
    wordCount: 0,
    path: "",
  },
  {
    id: "ch-2",
    kind: "chapter",
    title: "Chapter 2",
    parentId: "book-1",
    order: 1,
    wordCount: 0,
    path: "",
  },
  {
    id: "scene-a",
    kind: "scene",
    title: "Harbor",
    parentId: "ch-1",
    order: 0,
    wordCount: 0,
    path: "",
  },
  {
    id: "scene-b",
    kind: "scene",
    title: "Road",
    parentId: "ch-2",
    order: 0,
    wordCount: 0,
    path: "",
  },
  {
    id: "scene-c",
    kind: "scene",
    title: "Other book",
    parentId: "ch-3",
    order: 0,
    wordCount: 0,
    path: "",
  },
  {
    id: "ch-3",
    kind: "chapter",
    title: "Elsewhere",
    parentId: "book-2",
    order: 0,
    wordCount: 0,
    path: "",
  },
];

const prose = [
  {
    id: "scene-a",
    title: "Harbor",
    kind: "scene",
    body: "The harbor held a harboring light. Harbor again.",
  },
  { id: "scene-b", title: "Road", kind: "scene", body: "No boats on the road." },
  { id: "scene-c", title: "Other book", kind: "scene", body: "A harbor in the second book." },
  { id: "entry", title: "Canon", kind: "canon", body: "The harbor is canon and not a scene." },
];

describe("find and replace", () => {
  it("matches case-insensitively across scenes and skips canon", () => {
    const matches = findInScenes(nodes, prose, {
      find: "harbor",
      caseSensitive: false,
      wholeWord: false,
      scope: "project",
      scopeId: null,
    });
    expect(matches.map((match) => match.sceneId)).toEqual([
      "scene-a",
      "scene-a",
      "scene-a",
      "scene-c",
    ]);
    expect(countsByScene(matches).map((scene) => [scene.title, scene.count])).toEqual([
      ["Harbor", 3],
      ["Other book", 1],
    ]);
  });

  it("keeps case and whole words, and limits the search to a book or chapter", () => {
    const sensitive = findInScenes(nodes, prose, {
      find: "Harbor",
      caseSensitive: true,
      wholeWord: true,
      scope: "project",
      scopeId: null,
    });
    expect(sensitive).toHaveLength(1);
    expect(prose[0]!.body.slice(sensitive[0]!.start, sensitive[0]!.end)).toBe("Harbor");

    const words = findInScenes(nodes, prose, {
      find: "harbor",
      caseSensitive: false,
      wholeWord: true,
      scope: "book",
      scopeId: "book-1",
    });
    expect(words).toHaveLength(2);
    expect(words.every((match) => match.sceneId === "scene-a")).toBe(true);
    expect(prose[0]!.body.slice(words[0]!.start, words[0]!.end).toLowerCase()).toBe("harbor");

    const chapter = findInScenes(nodes, prose, {
      find: "road",
      caseSensitive: false,
      wholeWord: true,
      scope: "chapter",
      scopeId: "ch-2",
    });
    expect(chapter).toHaveLength(1);
    expect(chapter[0]?.sceneId).toBe("scene-b");
  });

  it("replaces only the chosen ranges", () => {
    const body = "The harbor held a harbor light.";
    const matches = findInScenes(
      [{ id: "scene-a", kind: "scene", parentId: null }],
      [{ id: "scene-a", title: "Harbor", kind: "scene", body }],
      { find: "harbor", caseSensitive: false, wholeWord: true, scope: "project", scopeId: null },
    );
    expect(matches).toHaveLength(2);
    const next = replaceRanges(body, [matches[0]!], "bay");
    expect(next).toBe("The bay held a harbor light.");
  });

  it("refuses a match whose text has moved", () => {
    const match: TextMatch = {
      id: "scene-a:4",
      sceneId: "scene-a",
      sceneTitle: "Harbor",
      start: 4,
      end: 10,
      snippet: "harbor",
    };
    expect(sameMatch("The harbor", match, "harbor", false)).toBe(true);
    expect(sameMatch("The market", match, "harbor", false)).toBe(false);
  });

  it("snapshots a scene and writes the markdown with the editor state cleared", async () => {
    const opened = await memoryApi.createProject("/memory", `Replace ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    await memoryApi.writeScene(
      opened.path,
      scene.id,
      "The harbor was quiet.",
      4,
      "eWpz",
      [],
      scene,
    );
    const matches = findInScenes(opened.nodes, await memoryApi.listProse(opened.path), {
      find: "harbor",
      caseSensitive: false,
      wholeWord: true,
      scope: "project",
      scopeId: null,
    });
    expect(matches).toHaveLength(1);
    const current = await memoryApi.readScene(opened.path, scene.id);
    const body = replaceRanges(current.body, matches, "bay");
    const replaced = await memoryApi.replaceSceneText(
      opened.path,
      scene.id,
      body,
      4,
      current.notes,
      scene,
      'Before replacing "harbor"',
    );
    expect(replaced.body).toBe("The bay was quiet.");
    expect(replaced.yjsBase64).toBeNull();
    expect(replaced.snapshots.map((item) => item.label)).toContain('Before replacing "harbor"');
    const before = await memoryApi.readSnapshot(opened.path, replaced.snapshots[0]!.id);
    expect(before.body).toBe("The harbor was quiet.");
  });
});
