import { describe, expect, it } from "vitest";
import { isSceneBreak, splitScenes } from "./sceneBreaks";

describe("scene breaks", () => {
  it.each(["* * *", "***", "\\*\\*\\*", "#", "# # #", "###", "⁂", "~", "~~~", "• • •", "---"])(
    "reads %j as a break",
    (line) => {
      expect(splitScenes(`One.\n\n${line}\n\nTwo.`)).toEqual(["One.", "Two."]);
    },
  );

  it("leaves emphasis, lists, and underlined headings in the text", () => {
    for (const line of ["*Quiet.*", "* a list item", "**Bold**", "Scene stealing", "–"]) {
      expect(isSceneBreak(line), line).toBe(false);
    }
    expect(splitScenes("A title\n---\nText.")).toEqual(["A title\n---\nText."]);
  });

  it("ignores breaks with nothing on one side, and keeps an empty chapter as one scene", () => {
    expect(splitScenes("***\n\nOne.\n\n***\n")).toEqual(["One."]);
    expect(splitScenes("")).toEqual([""]);
  });
});
