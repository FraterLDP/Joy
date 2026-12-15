import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { joinChapter, splitChapter, type ChapterPiece } from "./chapterDraft";

const scenes: ChapterPiece[] = [
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", title: "Harbor", body: "The harbor was quiet." },
  { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", title: "Road", body: "Then the lamp\n\nwent out." },
];

describe("chapter draft", () => {
  it("round-trips every scene, including a blank line inside one", () => {
    const split = splitChapter(
      joinChapter(scenes),
      scenes.map((scene) => scene.id),
    );
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.scenes).toEqual(scenes);
  });

  it("keeps an edit in one scene and leaves the other text alone", () => {
    const joined = joinChapter(scenes).replace("quiet.", "loud.");
    const split = splitChapter(
      joined,
      scenes.map((scene) => scene.id),
    );
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.scenes[0]?.body).toBe("The harbor was loud.");
    expect(split.scenes[1]?.body).toBe(scenes[1]?.body);
  });

  it("keeps text typed before the first boundary on the first scene", () => {
    const split = splitChapter(
      `A stray line.\n\n${joinChapter(scenes)}`,
      scenes.map((scene) => scene.id),
    );
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.scenes[0]?.body.startsWith("A stray line.")).toBe(true);
    expect(split.scenes[0]?.body).toContain("The harbor was quiet.");
    expect(split.scenes[1]?.body).toBe(scenes[1]?.body);
  });

  it("refuses a missing, extra, or duplicate boundary and returns no scenes", () => {
    const ids = scenes.map((scene) => scene.id);
    const joined = joinChapter(scenes);
    const missing = splitChapter(
      joined.replace(`::: joy-scene ${scenes[1]?.id} Road\n\n`, ""),
      ids,
    );
    const extra = splitChapter(
      `${joined}\n\n::: joy-scene cccccccc-cccc-4ccc-8ccc-cccccccccccc Extra\n\nMore.`,
      ids,
    );
    const duplicate = splitChapter(joined.replaceAll(scenes[1]!.id, scenes[0]!.id), ids);
    expect(missing.ok).toBe(false);
    expect(extra.ok).toBe(false);
    expect(duplicate.ok).toBe(false);
    if (!missing.ok) expect(missing.reason.length).toBeGreaterThan(10);
  });

  it("does not treat the words joy-scene inside a paragraph as a boundary", () => {
    const withWords: ChapterPiece[] = [
      { ...scenes[0]!, body: "She wrote ::: joy-scene in the margin." },
      scenes[1]!,
    ];
    const split = splitChapter(
      joinChapter(withWords),
      withWords.map((scene) => scene.id),
    );
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    expect(split.scenes[0]?.body).toBe("She wrote ::: joy-scene in the margin.");
  });
});

describe("chapter save against the project", () => {
  it("writes changed scenes, keeps notes, and snapshots only the scene that changed", async () => {
    const opened = await memoryApi.createProject("/tmp", "Chapter edit");
    const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
    const first = opened.nodes.find((node) => node.kind === "scene")!;
    const second = await memoryApi.createNode(opened.path, chapter.id, "scene", "Road");
    const note = {
      id: "note-1",
      quote: "harbor",
      body: "A margin note.",
      created: "2026-12-15T00:00:00Z",
    };
    await memoryApi.writeScene(
      opened.path,
      first.id,
      "The harbor was quiet.",
      4,
      null,
      [note],
      first,
    );
    await memoryApi.writeScene(
      opened.path,
      second.id,
      "Then the lamp went out.",
      5,
      null,
      [],
      second,
    );
    const pieces: ChapterPiece[] = [
      { id: first.id, title: first.title, body: "The harbor was quiet." },
      { id: second.id, title: "Road", body: "Then the lamp went out." },
    ];
    const edited = joinChapter(pieces).replace("quiet.", "loud.");
    const split = splitChapter(
      edited,
      pieces.map((piece) => piece.id),
    );
    expect(split.ok).toBe(true);
    if (!split.ok) return;
    for (const piece of split.scenes) {
      const previous = pieces.find((item) => item.id === piece.id)!;
      if (piece.body === previous.body && piece.title === previous.title) continue;
      const node = opened.nodes.find((item) => item.id === piece.id) ?? second;
      const stored = await memoryApi.readScene(opened.path, piece.id);
      await memoryApi.takeSnapshot(opened.path, piece.id, "Before chapter edit");
      await memoryApi.writeScene(
        opened.path,
        piece.id,
        piece.body,
        piece.body.split(/\s+/u).length,
        stored.yjsBase64,
        stored.notes,
        { ...node, title: piece.title || node.title },
      );
    }
    const harbor = await memoryApi.readScene(opened.path, first.id);
    const road = await memoryApi.readScene(opened.path, second.id);
    expect(harbor.body).toBe("The harbor was loud.");
    expect(harbor.notes).toEqual([note]);
    expect(harbor.snapshots.map((item) => item.label)).toEqual(["Before chapter edit"]);
    expect(road.body).toBe("Then the lamp went out.");
    expect(road.notes).toEqual([]);
    expect(road.snapshots).toEqual([]);
    const refused = splitChapter(
      "only one blob of text",
      pieces.map((piece) => piece.id),
    );
    expect(refused.ok).toBe(false);
    expect((await memoryApi.readScene(opened.path, first.id)).body).toBe("The harbor was loud.");
  });
});
