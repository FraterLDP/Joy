import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import {
  assignNotes,
  combineNotes,
  copyNotes,
  copyTitle,
  mergeBodies,
  nextSibling,
  orderAfter,
} from "./structure";
import type { NodeMeta } from "./types";

const note = (id: string, quote: string) => ({
  id,
  quote,
  body: "A note",
  created: "2026-01-01T00:00:00Z",
});

describe("split, merge, and duplicate", () => {
  it("keeps a note on the part that still contains its quote", () => {
    const notes = [note("a", "harbor"), note("b", "road")];
    const split = assignNotes(notes, "The harbor was quiet.", "Then the road.");
    expect(split.head.map((item) => item.id)).toEqual(["a"]);
    expect(split.tail.map((item) => item.id)).toEqual(["b"]);
  });

  it("joins the next scene and keeps both notes", () => {
    expect(mergeBodies("The harbor.", "The road.")).toBe("The harbor.\n\nThe road.");
    const notes = combineNotes([note("a", "harbor")], [note("b", "road")]);
    expect(notes.map((item) => item.quote)).toEqual(["harbor", "road"]);
  });

  it("copies notes with new ids and names the copy", () => {
    const copied = copyNotes([note("a", "harbor")]);
    expect(copied[0]?.quote).toBe("harbor");
    expect(copied[0]?.id).not.toBe("a");
    expect(copyTitle("Scene 1")).toBe("Scene 1 copy");
    expect(copyTitle("Scene 1 copy")).toBe("Scene 1 copy 2");
  });

  it("finds the next scene and the order that places a copy after the original", () => {
    const nodes = [
      { id: "a", kind: "scene", title: "A", parentId: "ch", order: 0, wordCount: 0, path: "" },
      { id: "b", kind: "scene", title: "B", parentId: "ch", order: 1, wordCount: 0, path: "" },
    ] satisfies NodeMeta[];
    expect(nextSibling(nodes, "a")?.id).toBe("b");
    expect(nextSibling(nodes, "b")).toBeNull();
    expect(orderAfter(nodes, "a", "copy")).toEqual(["a", "copy", "b"]);
  });

  it("snapshots the scene before a merge and does not copy snapshots onto a duplicate", async () => {
    const opened = await memoryApi.createProject("/memory", `Split ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    const margin = [note("a", "harbor")];
    await memoryApi.writeScene(
      opened.path,
      scene.id,
      "The harbor was quiet.",
      4,
      "eWpz",
      margin,
      scene,
    );
    await memoryApi.takeSnapshot(opened.path, scene.id, "Earlier");
    const current = await memoryApi.readScene(opened.path, scene.id);
    const next = await memoryApi.createNode(opened.path, chapter.id, "scene", "Road");
    await memoryApi.writeScene(
      opened.path,
      next.id,
      "The road went on.",
      4,
      null,
      [note("b", "road")],
      next,
    );
    const following = await memoryApi.readScene(opened.path, next.id);
    const merged = {
      body: mergeBodies(current.body, following.body),
      notes: combineNotes(current.notes, following.notes),
    };
    const replaced = await memoryApi.replaceSceneText(
      opened.path,
      scene.id,
      merged.body,
      8,
      merged.notes,
      scene,
      "Before merging with Road",
    );
    expect(replaced.body).toBe("The harbor was quiet.\n\nThe road went on.");
    expect(replaced.notes.map((item) => item.quote)).toEqual(["harbor", "road"]);
    expect(replaced.snapshots.map((item) => item.label)).toContain("Before merging with Road");
    await memoryApi.deleteNode(opened.path, next.id);
    const copy = await memoryApi.createNode(
      opened.path,
      chapter.id,
      "scene",
      copyTitle(scene.title),
    );
    await memoryApi.writeScene(
      opened.path,
      copy.id,
      current.body,
      4,
      null,
      copyNotes(current.notes),
      copy,
    );
    const duplicated = await memoryApi.readScene(opened.path, copy.id);
    expect(duplicated.body).toBe("The harbor was quiet.");
    expect(duplicated.yjsBase64).toBeNull();
    expect(duplicated.snapshots).toEqual([]);
    expect(duplicated.notes[0]?.quote).toBe("harbor");
    expect(duplicated.notes[0]?.id).not.toBe("a");
  });
});
