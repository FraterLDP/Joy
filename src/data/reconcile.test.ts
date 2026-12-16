import { describe, expect, it } from "vitest";
import {
  alignScenes,
  chapterImportText,
  looseKey,
  matchChapters,
  planVersion,
  updatePlan,
  type ExistingChapter,
} from "./reconcile";
import { splitManuscript } from "./importText";

const one = (id: string, title: string, body: string): ExistingChapter => ({
  id,
  title,
  scenes: [{ id: `${id}-s1`, title: "Scene 1", body }],
});

describe("looseKey", () => {
  it("ignores emphasis, escapes, curly quotes and spacing", () => {
    expect(looseKey("“It’s *fine*,”  she said\\.")).toBe(looseKey('"It\'s _fine_," she said.'));
  });
});

describe("matchChapters", () => {
  it("matches by title, then by title without its number, then by text", () => {
    const existing = [
      one("a", "Chapter 1: The Barn", "Hay and dust."),
      one("b", "Chapter 2: The River", "Water ran cold over the stones all night."),
      one("c", "Chapter 3", "The sheriff rode into town at noon with a broken saddle."),
    ];
    const imported = [
      { title: "Chapter 1: The Barn", body: "Hay." },
      { title: "Chapter 3: The River", body: "Water." },
      { title: "Chapter 2", body: "The sheriff rode into town at dusk with a broken saddle." },
      { title: "Chapter 4", body: "Something entirely different." },
    ];
    expect(matchChapters(existing, imported)).toEqual([0, 1, 2, null]);
  });
});

describe("matchChapters with numbered titles", () => {
  it("follows the text when a chapter was inserted and the rest renumbered", () => {
    const existing = [
      one("a", "Chapter 1", "The wagon broke an axle crossing the dry creek bed."),
      one("b", "Chapter 2", "At the fort the colonel refused to see them until morning."),
    ];
    const imported = [
      { title: "Chapter 1", body: "The wagon broke an axle crossing the dry creek bed." },
      { title: "Chapter 2", body: "A storm came over the ridge and they sheltered in a cave." },
      { title: "Chapter 3", body: "At the fort the colonel refused to see them until dawn." },
    ];
    expect(matchChapters(existing, imported)).toEqual([0, null, 1]);
  });
});

describe("alignScenes", () => {
  const scenes = [
    { id: "s1", title: "One", body: "Alpha.\n\nBravo." },
    { id: "s2", title: "Two", body: "Charlie.\n\nDelta." },
  ];

  it("splits on break lines when there is one per scene boundary", () => {
    expect(alignScenes(scenes, "Alpha.\n\n#\n\nCharlie.\n\nDelta.")).toEqual([
      "Alpha.",
      "Charlie.\n\nDelta.",
    ]);
  });

  it("keeps each paragraph with its old scene and edits in place", () => {
    expect(alignScenes(scenes, "Alpha.\n\nBravo, revised.\n\nCharlie.\n\nNew.\n\nDelta.")).toEqual([
      "Alpha.\n\nBravo, revised.",
      "Charlie.\n\nNew.\n\nDelta.",
    ]);
  });

  it("puts paragraphs added at the very start in the first scene", () => {
    expect(alignScenes(scenes, "Prelude.\n\nAlpha.\n\nBravo.\n\nCharlie.\n\nDelta.")).toEqual([
      "Prelude.\n\nAlpha.\n\nBravo.",
      "Charlie.\n\nDelta.",
    ]);
  });

  it("leaves a scene empty when all its paragraphs were cut", () => {
    expect(alignScenes(scenes, "Charlie.\n\nDelta.")).toEqual(["", "Charlie.\n\nDelta."]);
  });

  it("matches paragraphs that only changed formatting in Word", () => {
    expect(alignScenes(scenes, "*Alpha.*\n\nBravo.\n\nCharlie.\n\nDelta.")[0]).toBe(
      "*Alpha.*\n\nBravo.",
    );
  });
});

describe("planVersion", () => {
  it("marks chapters changed, unchanged, new and missing, and places new ones", () => {
    const existing = [
      one("a", "Chapter 1", "Same text."),
      one("b", "Chapter 2", "Old text here."),
      one("c", "Chapter 3", "Cut from the new draft entirely, nothing in common."),
    ];
    const plans = planVersion(
      existing,
      splitManuscript(
        "# Chapter 1\n\nSame text.\n\n# Chapter 2\n\nNew text here.\n\n# Interlude\n\nFresh.",
      ),
    );
    expect(plans.map((plan) => [plan.title, plan.status])).toEqual([
      ["Chapter 1", "same"],
      ["Chapter 2", "changed"],
      ["Interlude", "new"],
      ["Chapter 3", "missing"],
    ]);
    expect(plans[2]!.afterId).toBe("b");
    expect(plans[1]!.scenes[0]!.after).toBe("New text here.");
  });

  it("notes a renamed chapter", () => {
    const plans = planVersion(
      [one("a", "Chapter 1: Dawn", "The sun rose over the long valley and the herd.")],
      [{ title: "Chapter 1: Daybreak", body: "The sun rose over the long valley and the cattle." }],
    );
    expect(plans[0]!.status).toBe("changed");
    expect(plans[0]!.newTitle).toBe("Chapter 1: Daybreak");
  });
});

describe("single chapter import", () => {
  it("uses the body of a file that holds just that chapter", () => {
    const raw = "# Chapter 2\n\nNew text.";
    expect(chapterImportText(splitManuscript(raw), raw)).toBe("New text.");
  });

  it("uses a file with no headings whole", () => {
    const raw = "First.\n\nSecond.";
    expect(chapterImportText(splitManuscript(raw), raw)).toBe(raw);
  });

  it("reports an unchanged chapter as the same", () => {
    expect(updatePlan(one("a", "Chapter 1", "Same.\n\nText."), "Same.\n\n\nText.").status).toBe(
      "same",
    );
  });
});
