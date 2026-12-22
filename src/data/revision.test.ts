import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { normalizeRevision, revisionRows, type RevisionChapter } from "./revision";

const chapter = (id: string, body: string, words = 1000, notes = []): RevisionChapter => ({
  id,
  title: id,
  words,
  scenes: [{ id: `${id}-s`, title: "Scene 1", body, notes }],
});

describe("the revision desk", () => {
  it("finds what the writer left marked, and never flags a clean page", () => {
    const rows = revisionRows(
      [
        chapter(
          "One",
          "The boat came in.\n\nHe said \\[better line here\\] and left. Its name was TK.",
        ),
        chapter("Two", "A quiet day, and [a link](https://example.com) too."),
        chapter("Three", ""),
      ],
      [{ summary: "Ada's eyes are blue, then green.", sceneIds: ["One-s", "Two-s"] }],
    );
    expect(rows[0]!.flags.map((flag) => flag.text)).toEqual(["[better line here]", "TK"]);
    expect(rows[1]!.flags.map((flag) => flag.kind)).toEqual(["continuity"]);
    expect(rows[2]!.flags).toMatchObject([{ kind: "empty", sceneId: "Three-s" }]);
  });

  it("points at a chapter that is unlike the others", () => {
    const plain = "The boat came in and the rope went over the post. ".repeat(20);
    const rows = revisionRows(
      [
        chapter("One", plain),
        chapter("Two", plain, 2600),
        chapter("Three", "She felt cold. She saw the boat. ".repeat(6)),
      ],
      [],
    );
    expect(rows[0]!.flags).toEqual([]);
    expect(rows[1]!.flags[0]!.text).toBe("2.6 times as long as your middle chapter.");
    expect(rows[2]!.flags[0]!.text).toMatch(/^More words like felt and saw .*felt 6/);
  });

  it("keeps passes and to-dos, and drops what it cannot read", async () => {
    const opened = await memoryApi.createProject("/memory", `Revise ${crypto.randomUUID()}`);
    const saved = await memoryApi.writeRevision(opened.path, {
      passes: [{ id: "p", name: " Story ", ask: "", chapters: ["a", "a"] }],
      todos: [{ id: "t", text: "Check the tide", done: false, sceneId: null }],
    });
    expect(saved.passes[0]).toEqual({ id: "p", name: "Story", ask: "", chapters: ["a"] });
    expect(await memoryApi.loadRevision(opened.path)).toEqual(saved);
    expect(normalizeRevision({ passes: [null, { id: "x" }], todos: "no" })).toEqual({
      passes: [],
      todos: [],
    });
  });
});
