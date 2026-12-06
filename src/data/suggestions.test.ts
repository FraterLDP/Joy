import { describe, expect, it } from "vitest";
import {
  applySceneEdits,
  normalizeSuggestions,
  openSuggestions,
  reviewSuggestion,
  settleEdits,
  staleEdits,
  suggestionsForScene,
  wordDiff,
} from "./suggestions";

describe("connector suggestions", () => {
  it("keeps a suggestion out of the manuscript until the writer accepts it", () => {
    const scene = "The lamp stayed lit.";
    const file = normalizeSuggestions({
      items: [
        { id: "1", kind: "note", title: "lamp", body: "Which lamp?", status: "open" },
        { id: "2", kind: "canon", title: "Bram", body: "Mends nets." },
      ],
    });
    expect(openSuggestions(file).map((item) => item.title)).toEqual(["lamp", "Bram"]);
    const rejected = reviewSuggestion(file, "1", "rejected");
    expect(openSuggestions(rejected).map((item) => item.id)).toEqual(["2"]);
    expect(scene).toBe("The lamp stayed lit.");
    expect(JSON.stringify(rejected)).not.toContain("sk-");
  });
});

describe("Claude's revisions", () => {
  const scene = "Maeve came down the hill.\n\nShe was *tired* and the rain was cold.";
  const edits = [
    { find: "came down the hill", replace: "stumbled down the hill" },
    { find: "She was *tired* and ", replace: "" },
    { find: "the rain was cold.", replace: "the rain was cold. Then the bell rang." },
  ];

  it("keeps revision fields and drops broken ones", () => {
    const file = normalizeSuggestions({
      items: [
        { id: "r1", kind: "scene-edit", title: "Sharper", sceneId: "s1", edits },
        { id: "r2", kind: "scene-edit", title: "No scene", edits },
        { id: "r3", kind: "scene-edit", title: "No edits", sceneId: "s1", edits: [] },
        { id: "n1", kind: "scene-new", title: "Night", body: "Dark.", chapterId: "c1" },
        { id: "t1", kind: "timeline-event", title: "Bell", year: "812", month: 0 },
        { id: "x1", kind: "poem", title: "?" },
      ],
    });
    expect(file.items.map((item) => item.id)).toEqual(["r1", "n1", "t1"]);
    expect(file.items[0].edits?.[0]).toEqual({ ...edits[0], status: "open" });
    expect(file.items[2]).toMatchObject({ year: 812, month: 1, day: 1 });
    expect(suggestionsForScene(file, "s1").map((item) => item.id)).toEqual(["r1"]);
  });

  it("applies only the chosen edits and reports passages that changed", () => {
    const all = applySceneEdits(scene, edits, [2, 0, 1]);
    expect(all.body).toBe(
      "Maeve stumbled down the hill.\n\nShe was the rain was cold. Then the bell rang.".replace(
        "She was the",
        "the",
      ),
    );
    expect(all.applied).toEqual([0, 1, 2]);

    const some = applySceneEdits(scene, edits, [0]);
    expect(some.body).toContain("stumbled");
    expect(some.body).toContain("*tired*");

    const edited = scene.replace("came down", "walked down");
    const conflicted = applySceneEdits(edited, edits, [0, 1]);
    expect(conflicted.conflicts).toEqual([0]);
    expect(conflicted.applied).toEqual([1]);
    expect(conflicted.body).toContain("walked down");
    expect(staleEdits(edited, edits)).toEqual([0]);
  });

  it("never applies a passage that now appears twice", () => {
    const twice = "The lamp. The lamp.";
    const outcome = applySceneEdits(twice, [{ find: "The lamp.", replace: "A torch." }], [0]);
    expect(outcome.body).toBe(twice);
    expect(outcome.conflicts).toEqual([0]);
  });

  it("settles a revision once every edit is reviewed", () => {
    const [item] = normalizeSuggestions({
      items: [{ id: "r1", kind: "scene-edit", title: "", sceneId: "s1", edits }],
    }).items;
    const partly = settleEdits(item, [{ index: 0, status: "accepted" }]);
    expect(partly.status).toBe("open");
    const done = settleEdits(partly, [
      { index: 1, status: "rejected" },
      { index: 2, status: "rejected" },
    ]);
    expect(done.status).toBe("accepted");
    const none = settleEdits(
      item,
      [0, 1, 2].map((index) => ({ index, status: "rejected" as const })),
    );
    expect(none.status).toBe("rejected");
  });

  it("marks removed and added words", () => {
    expect(wordDiff("She was tired and cold", "She was weary and cold")).toEqual([
      { kind: "same", text: "She was " },
      { kind: "removed", text: "tired " },
      { kind: "added", text: "weary " },
      { kind: "same", text: "and cold" },
    ]);
    // A rewritten sentence reads as whole struck and new phrases, not alternating words
    // matched on the spaces between them.
    expect(
      wordDiff("She was tired and the rain was cold.", "The rain had found her coat."),
    ).toEqual([
      { kind: "removed", text: "She was tired and the " },
      { kind: "added", text: "The " },
      { kind: "same", text: "rain " },
      { kind: "removed", text: "was cold." },
      { kind: "added", text: "had found her coat." },
    ]);
    expect(wordDiff("Gone.", "")).toEqual([{ kind: "removed", text: "Gone." }]);
  });
});
