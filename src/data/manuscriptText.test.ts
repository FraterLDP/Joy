import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import { describe, expect, it } from "vitest";
import { plainProse, readProse, runsText, sliceRuns } from "./manuscriptText";

describe("readProse", () => {
  it("reads emphasis, underline, and strikethrough", () => {
    const [block] = readProse("She *kept* **on** ***now*** <u>under</u> ~~gone~~ snake_case_x.");
    expect(
      block?.runs.filter((run) => run.text.trim()).map((run) => [run.text, run.bold, run.italic]),
    ).toEqual([
      ["She ", false, false],
      ["kept", false, true],
      ["on", true, false],
      ["now", true, true],
      ["under", false, false],
      ["gone", false, false],
      [" snake_case_x.", false, false],
    ]);
    expect(block?.runs.find((run) => run.text === "under")?.underline).toBe(true);
    expect(block?.runs.find((run) => run.text === "gone")?.strike).toBe(true);
  });

  it("gives back exactly what the writing page holds", () => {
    const words = String.raw`Smith & Sons, 5 < 6 * 2, [b] _x_ back\slash <u`;
    const manager = new MarkdownManager({ extensions: [StarterKit.configure({ link: false })] });
    const saved = manager.serialize({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: words }] }],
    });
    expect(saved).toContain("&amp;");
    expect(plainProse(saved)).toBe(words);
  });

  it("knows quotes, headings, lists, and both kinds of scene break", () => {
    const blocks = readProse(
      "## Dusk\n\n> A letter.\n>\n> *Yours*\n\n3. three\n4. four\n\n- dot\n\n---\n\n\\* \\* \\*\n\n#\n\nEnd.",
    );
    expect(blocks.map((block) => [block.kind, block.marker, runsText(block.runs)])).toEqual([
      ["heading", undefined, "Dusk"],
      ["quote", undefined, "A letter."],
      ["quote", undefined, "Yours"],
      ["item", "3.", "three"],
      ["item", "4.", "four"],
      ["item", "•", "dot"],
      ["rule", undefined, ""],
      ["rule", undefined, ""],
      ["rule", undefined, ""],
      ["paragraph", undefined, "End."],
    ]);
  });

  it("keeps line breaks, and never drops words it does not know", () => {
    expect(plainProse("line  \ntwo\nthree")).toBe("line\ntwo\nthree");
    expect(
      plainProse("[Note]: something\n\n    indented\n\n| a | b |\n|---|---|\n| c | d |"),
    ).toMatch(/Note.*something[\s\S]*indented[\s\S]*a[\s\S]*d/);
  });

  it("slices runs without losing a style", () => {
    const runs = readProse("one *two* three")[0]!.runs;
    expect(sliceRuns(runs, 2, 6).map((run) => [run.text, run.italic])).toEqual([
      ["e ", false],
      ["tw", true],
    ]);
  });
});
