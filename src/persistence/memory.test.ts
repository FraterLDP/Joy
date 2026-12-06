import { describe, expect, it } from "vitest";
import { FIRST_BOOK_TITLE, memoryApi } from "./memory";

describe("a new project", () => {
  it("names its first book on its own, so the binder does not repeat the series name", async () => {
    const name = `The Hallowed Veil ${crypto.randomUUID()}`;
    const opened = await memoryApi.createProject("/memory", name);
    const series = opened.nodes.filter((node) => node.kind === "series");
    const books = opened.nodes.filter((node) => node.kind === "book");
    expect(series.map((node) => node.title)).toEqual([name]);
    expect(books.map((node) => node.title)).toEqual([FIRST_BOOK_TITLE]);
    const titles = opened.nodes.filter((node) => node.kind !== "scene").map((node) => node.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("persists library documents separately from manuscript nodes, word counts, and exports, and labels search hits as Library", async () => {
    const name = `Library Project ${crypto.randomUUID()}`;
    const opened = await memoryApi.createProject("/memory", name);
    const initialNodes = opened.nodes.length;
    const book = opened.nodes.find((node) => node.kind === "book")!;

    const guide = await memoryApi.createLibraryDoc(opened.path, {
      title: "Harbor Magic Guide",
      tags: ["worldbuilding", "magic", "Magic"],
      sourceFileName: "harbor-magic.md",
      body: "Tide glass lanterns glow amber during neap tides.",
    });
    expect(guide.slug).toBe("harbor-magic-guide");
    expect(guide.tags).toEqual(["worldbuilding", "magic"]);
    expect(guide.useInChat).toBe(true);
    expect(guide.sourceFileName).toBe("harbor-magic.md");

    const second = await memoryApi.createLibraryDoc(opened.path, {
      title: "Harbor Magic Guide",
      body: "Second copy.",
      useInChat: false,
    });
    expect(second.slug).toBe("harbor-magic-guide-2");
    expect(second.useInChat).toBe(false);

    const listed = await memoryApi.listLibrary(opened.path);
    expect(listed).toHaveLength(2);
    expect((await memoryApi.readLibraryDoc(opened.path, guide.id)).body).toContain("neap tides");

    const updated = await memoryApi.updateLibraryDoc(opened.path, guide.id, {
      title: "Tide Lantern Compendium",
      tags: ["lanterns", "rules"],
      useInChat: false,
      body: "Salt-glass lanterns hold stormlight until dawn.",
    });
    expect(updated.title).toBe("Tide Lantern Compendium");
    expect(updated.tags).toEqual(["lanterns", "rules"]);
    expect(updated.useInChat).toBe(false);

    const reopened = await memoryApi.openProject(opened.path);
    expect(reopened.nodes).toHaveLength(initialNodes);
    expect(reopened.nodes.reduce((sum, node) => sum + node.wordCount, 0)).toBe(0);
    const exported = await memoryApi.readBook(opened.path, book.id);
    expect(exported.chapters.flatMap((chapter) => chapter.scenes)).toHaveLength(1);
    expect(exported.chapters[0]?.scenes[0]?.body).toBe("");

    const hits = await memoryApi.search(opened.path, "stormlight");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      id: guide.id,
      kind: "library",
      title: "Tide Lantern Compendium",
      label: "Library",
    });

    await memoryApi.deleteLibraryDoc(opened.path, guide.id);
    expect(await memoryApi.listLibrary(opened.path)).toHaveLength(1);
    expect(await memoryApi.search(opened.path, "stormlight")).toEqual([]);
    await expect(memoryApi.readLibraryDoc(opened.path, guide.id)).rejects.toThrow();
  });

  it("persists project ignored dictionary words and liveProofreading feature setting", async () => {
    const name = `Proofread Project ${crypto.randomUUID()}`;
    const opened = await memoryApi.createProject("/memory", name);
    expect(opened.manifest.features.liveProofreading).toBe(true);
    const updated = await memoryApi.updateProject(opened.path, {
      dictionary: ["Zyrathian", "zyrathian", "Veldris"],
      features: { ...opened.manifest.features, liveProofreading: false },
    });
    expect(updated.dictionary).toEqual(["Zyrathian", "Veldris"]);
    expect(updated.features.liveProofreading).toBe(false);
    const reopened = await memoryApi.openProject(opened.path);
    expect(reopened.manifest.dictionary).toEqual(["Zyrathian", "Veldris"]);
    expect(reopened.manifest.features.liveProofreading).toBe(false);
  });
});
