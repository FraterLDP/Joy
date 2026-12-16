import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import {
  addScene,
  normalizeCollections,
  refreshFromSearch,
  removeScene,
  scenesFromHits,
} from "./collections";

describe("collections", () => {
  it("keeps a named list and drops a blank one", () => {
    const file = normalizeCollections({
      collections: [
        { id: "c1", name: " Night ", sceneIds: ["a", "a", "b"], search: " lamp " },
        { id: "", name: "Nope", sceneIds: [], search: "" },
      ],
    });
    expect(file.collections).toEqual([
      { id: "c1", name: "Night", sceneIds: ["a", "b"], search: "lamp" },
    ]);
  });

  it("adds and removes a scene by hand, and refreshes only a saved search", () => {
    const file = normalizeCollections({
      collections: [{ id: "c1", name: "Night", sceneIds: ["a"], search: "" }],
    });
    const added = addScene(file, "c1", "b");
    expect(added.collections[0]?.sceneIds).toEqual(["a", "b"]);
    expect(removeScene(added, "c1", "a").collections[0]?.sceneIds).toEqual(["b"]);
    const searched = { id: "c2", name: "Lamps", sceneIds: ["old"], search: "lamp" };
    expect(
      refreshFromSearch(searched, [
        { id: "s1", kind: "scene" },
        { id: "note", kind: "note" },
      ]).sceneIds,
    ).toEqual(["s1"]);
    expect(refreshFromSearch(file.collections[0]!, [{ id: "s1", kind: "scene" }]).sceneIds).toEqual(
      ["a"],
    );
    expect(scenesFromHits([{ id: "s1", kind: "scene" }])).toEqual(["s1"]);
  });

  it("stores the list in the project and reloads it", async () => {
    const opened = await memoryApi.createProject("/tmp", "Collections");
    await memoryApi.writeCollections(opened.path, {
      collections: [{ id: "c1", name: "Night", sceneIds: ["scene-1"], search: "harbor" }],
    });
    const loaded = await memoryApi.loadCollections(opened.path);
    expect(loaded.collections[0]?.name).toBe("Night");
    expect(loaded.collections[0]?.search).toBe("harbor");
  });
});
