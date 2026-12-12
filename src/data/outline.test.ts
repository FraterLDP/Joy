import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { manuscriptOutline } from "./outline";

describe("manuscript outline", () => {
  it("lists chapters and scenes in binder order and totals the words", () => {
    const books = manuscriptOutline(
      [
        { id: "book", kind: "book", title: "Book 1", parentId: "series", order: 0, wordCount: 0 },
        { id: "ch-2", kind: "chapter", title: "Later", parentId: "book", order: 1, wordCount: 0 },
        { id: "ch-1", kind: "chapter", title: "Opening", parentId: "book", order: 0, wordCount: 0 },
        { id: "s-b", kind: "scene", title: "Road", parentId: "ch-1", order: 1, wordCount: 10 },
        { id: "s-a", kind: "scene", title: "Harbor", parentId: "ch-1", order: 0, wordCount: 4 },
        { id: "s-c", kind: "scene", title: "Night", parentId: "ch-2", order: 0, wordCount: 6 },
      ],
      [
        { id: "s-a", synopsis: "A light on the water.", status: "draft", labels: ["night"] },
        { id: "s-b", synopsis: "", status: "", labels: [] },
      ],
      [
        { id: "ch-1", synopsis: "The town before the storm." },
        { id: "ch-2", synopsis: "" },
      ],
    );
    expect(books).toHaveLength(1);
    expect(books[0]?.words).toBe(20);
    expect(books[0]?.chapters.map((chapter) => chapter.title)).toEqual(["Opening", "Later"]);
    expect(books[0]?.chapters[0]).toMatchObject({
      synopsis: "The town before the storm.",
      words: 14,
    });
    expect(books[0]?.chapters[0]?.scenes.map((scene) => scene.title)).toEqual(["Harbor", "Road"]);
    expect(books[0]?.chapters[0]?.scenes[0]).toMatchObject({
      words: 4,
      synopsis: "A light on the water.",
      status: "draft",
      labels: ["night"],
    });
    expect(books[0]?.chapters[1]?.words).toBe(6);
  });

  it("reads scene fields and the chapter synopsis from the project", async () => {
    const opened = await memoryApi.createProject("/memory", `Outline ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    const book = opened.nodes.find((node) => node.kind === "book")!;
    await memoryApi.writeScene(opened.path, scene.id, "The harbor was quiet.", 4, null, [], scene);
    await memoryApi.writeSceneMeta(opened.path, scene.id, "A light.", "draft", ["night"]);
    await memoryApi.writeChapterBody(opened.path, chapter.id, "Before the storm.");
    const fresh = await memoryApi.openProject(opened.path);
    const prose = await memoryApi.listProse(opened.path);
    const cards = await memoryApi.listSceneMeta(opened.path);
    const outline = manuscriptOutline(
      fresh.nodes,
      cards,
      prose
        .filter((item) => item.kind === "chapter")
        .map((item) => ({ id: item.id, synopsis: item.body })),
    );
    expect(outline.find((item) => item.id === book.id)?.words).toBe(4);
    expect(outline[0]?.chapters[0]?.synopsis).toBe("Before the storm.");
    expect(outline[0]?.chapters[0]?.scenes[0]).toMatchObject({
      synopsis: "A light.",
      status: "draft",
      labels: ["night"],
      words: 4,
    });
  });
});
