import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { restoreParent } from "./trash";

describe("restore placement", () => {
  it("keeps the original parent when that parent is still in the project", () => {
    const nodes = [
      { id: "chapter-1", kind: "chapter" },
      { id: "chapter-2", kind: "chapter" },
    ];
    expect(restoreParent(nodes, { kind: "scene", parentId: "chapter-2" })).toBe("chapter-2");
  });

  it("uses the first chapter, book, or series when the original parent is gone", () => {
    const nodes = [
      { id: "series-1", kind: "series" },
      { id: "book-1", kind: "book" },
      { id: "chapter-9", kind: "chapter" },
    ];
    expect(restoreParent(nodes, { kind: "scene", parentId: "missing" })).toBe("chapter-9");
    expect(restoreParent(nodes, { kind: "chapter", parentId: "missing" })).toBe("book-1");
    expect(restoreParent(nodes, { kind: "book", parentId: "missing" })).toBe("series-1");
  });

  it("refuses a scene when no chapter is left", () => {
    expect(restoreParent([{ id: "book-1", kind: "book" }], { kind: "scene", parentId: null })).toBe(
      null,
    );
  });
});

describe("trash in the project folder", () => {
  it("moves a scene aside with its text, notes, and snapshot, then restores it", async () => {
    const opened = await memoryApi.createProject("/memory", `Trash ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    await memoryApi.writeScene(
      opened.path,
      scene.id,
      "The harbor was quiet.",
      4,
      "eWpz",
      [{ id: "note-1", quote: "harbor", body: "Which harbor?", created: "2026-01-01T00:00:00Z" }],
      scene,
    );
    const snap = await memoryApi.takeSnapshot(opened.path, scene.id, "Before the cut");
    const left = await memoryApi.deleteNode(opened.path, scene.id);
    expect(left.some((node) => node.id === scene.id)).toBe(false);
    const trash = await memoryApi.listTrash(opened.path);
    expect(trash.map((item) => item.nodeId)).toEqual([scene.id]);
    expect(trash[0]?.parentId).toBe(chapter.id);
    const back = await memoryApi.restoreTrash(opened.path, trash[0]!.id);
    expect(back.some((node) => node.id === scene.id)).toBe(true);
    const restored = await memoryApi.readScene(opened.path, scene.id);
    expect(restored.body).toBe("The harbor was quiet.");
    expect(restored.notes).toHaveLength(1);
    expect(restored.yjsBase64).toBe("eWpz");
    expect(restored.snapshots.map((item) => item.id)).toContain(snap.id);
    expect(await memoryApi.listTrash(opened.path)).toEqual([]);
  });

  it("restores a chapter before the scene that lived in it", async () => {
    const opened = await memoryApi.createProject("/memory", `Restore all ${crypto.randomUUID()}`);
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    await memoryApi.deleteNode(opened.path, scene.id);
    await memoryApi.deleteNode(opened.path, chapter.id);
    const sceneTrash = (await memoryApi.listTrash(opened.path)).find(
      (item) => item.nodeId === scene.id,
    )!;
    await expect(memoryApi.restoreTrash(opened.path, sceneTrash.id)).rejects.toThrow(/parent/i);
    await memoryApi.restoreAllTrash(opened.path);
    const nodes = (await memoryApi.openProject(opened.path)).nodes;
    expect(nodes.find((node) => node.id === scene.id)?.parentId).toBe(chapter.id);
    expect(await memoryApi.listTrash(opened.path)).toEqual([]);
  });

  it("puts a scene in the remaining chapter when its own chapter is gone", async () => {
    const opened = await memoryApi.createProject("/memory", `Fallback ${crypto.randomUUID()}`);
    const book = opened.nodes.find((node) => node.kind === "book")!;
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const spare = await memoryApi.createNode(opened.path, book.id, "chapter", "Chapter 2");
    await memoryApi.deleteNode(opened.path, scene.id);
    await memoryApi.deleteNode(opened.path, chapter.id);
    const sceneTrash = (await memoryApi.listTrash(opened.path)).find(
      (item) => item.nodeId === scene.id,
    )!;
    const nodes = await memoryApi.restoreTrash(opened.path, sceneTrash.id);
    expect(nodes.find((node) => node.id === scene.id)?.parentId).toBe(spare.id);
  });

  it("trashes a wiki entry, a map, and a library document, then restores them", async () => {
    const opened = await memoryApi.createProject("/memory", `Desk ${crypto.randomUUID()}`);
    await memoryApi.writeEntry(opened.path, {
      id: "ada",
      title: "Ada",
      entryType: "character",
      aliases: [],
      tags: [],
      fields: [],
      progressions: [],
      links: [],
      created: "",
      updated: "",
      body: "Keeps a lamp.",
      secret: false,
      spoilerLevel: 0,
    });
    await memoryApi.writeMap(opened.path, {
      id: "coast",
      title: "Coast",
      parentId: null,
      imageName: null,
      layers: [],
      pins: [],
      regions: [],
    });
    await memoryApi.writeMapImage(opened.path, "coast", "coast.png", "cG5n");
    const doc = await memoryApi.createLibraryDoc(opened.path, {
      title: "Harbor notes",
      tags: [],
      body: "The lamp.",
      useInChat: true,
    });
    await memoryApi.deleteEntry(opened.path, "ada");
    await memoryApi.deleteMap(opened.path, "coast");
    await memoryApi.deleteLibraryDoc(opened.path, doc.id);
    expect((await memoryApi.loadWorld(opened.path)).entries).toEqual([]);
    expect((await memoryApi.loadWorld(opened.path)).maps).toEqual([]);
    expect(await memoryApi.listLibrary(opened.path)).toEqual([]);
    const trash = await memoryApi.listTrash(opened.path);
    expect(trash.map((item) => item.kind).sort()).toEqual(["canon", "library", "map"]);
    await memoryApi.restoreAllTrash(opened.path);
    const world = await memoryApi.loadWorld(opened.path);
    expect(world.entries[0]?.title).toBe("Ada");
    expect(world.entries[0]?.body).toBe("Keeps a lamp.");
    expect(world.maps[0]?.title).toBe("Coast");
    expect((await memoryApi.readMapImage(opened.path, "coast"))?.base64).toBe("cG5n");
    expect((await memoryApi.listLibrary(opened.path))[0]?.body).toBe("The lamp.");
    expect(await memoryApi.listTrash(opened.path)).toEqual([]);
  });
});
