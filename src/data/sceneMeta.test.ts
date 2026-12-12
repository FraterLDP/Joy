import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { parseLabels, searchableSceneText } from "./sceneMeta";

describe("scene synopsis, status, and labels", () => {
  it("parses labels and builds the searchable text without inventing fields", () => {
    expect(parseLabels(" night, Harbor, night , ")).toEqual(["night", "Harbor"]);
    expect(searchableSceneText("The harbor.", { synopsis: "", status: "", labels: [] })).toBe(
      "The harbor.",
    );
    expect(
      searchableSceneText("The harbor.", {
        synopsis: "A light on the water.",
        status: "draft",
        labels: ["night"],
      }),
    ).toBe("The harbor.\n\nA light on the water.\ndraft\nnight");
  });

  it("stores scene fields beside the page and the chapter synopsis as the chapter body", async () => {
    const opened = await memoryApi.createProject("/memory", `Synopsis ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    await memoryApi.writeScene(opened.path, scene.id, "The harbor was quiet.", 4, null, [], scene);
    const saved = await memoryApi.writeSceneMeta(opened.path, scene.id, "  A light. ", "draft", [
      "night",
      "Night",
    ]);
    expect(saved.synopsis).toBe("A light.");
    expect(saved.status).toBe("draft");
    expect(saved.labels).toEqual(["night"]);
    expect(saved.body).toBe("The harbor was quiet.");
    expect(await memoryApi.writeChapterBody(opened.path, chapter.id, "Before the storm.")).toBe(
      "Before the storm.",
    );
    const hits = await memoryApi.search(opened.path, "light");
    expect(hits.some((hit) => hit.id === scene.id)).toBe(true);
    const chapterHits = await memoryApi.search(opened.path, "storm");
    expect(chapterHits.some((hit) => hit.id === chapter.id)).toBe(true);
    const cleared = await memoryApi.writeSceneMeta(opened.path, scene.id, "", "", []);
    expect(cleared.synopsis).toBe("");
    expect(await memoryApi.search(opened.path, "light")).toEqual([]);
  });
});
