import { describe, expect, it } from "vitest";
import { fixMechanical, platformChecklist, preflight } from "./preflight";

const clean = {
  title: "Lantern",
  chapterHeadings: true,
  copyright: "Copyright 2026.",
  chapters: [
    {
      title: "Chapter 1",
      scenes: [{ id: "s1", title: "Harbor", body: "The harbor was quiet." }],
    },
  ],
};

describe("preflight", () => {
  it("flags straight quotes, double spaces, empties, a long paragraph, and a soft image", () => {
    const issues = preflight({
      title: "Lantern",
      chapterHeadings: true,
      copyright: "",
      chapters: [
        {
          title: "",
          scenes: [
            { id: "s1", title: "Harbor", body: 'She said "hello"  and left.' },
            { id: "s2", title: "Empty", body: "   " },
            {
              id: "s3",
              title: "Picture",
              body: `![map](map.png)\n\n${Array.from({ length: 200 }, () => "word").join(" ")}`,
            },
          ],
        },
        { title: "Gone", scenes: [] },
      ],
      images: [{ sceneId: "s3", name: "map.png", widthPx: 300, heightPx: 300, widthIn: 2 }],
    });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("missing-copyright");
    expect(codes).toContain("missing-heading");
    expect(codes).toContain("straight-quotes");
    expect(codes).toContain("double-space");
    expect(codes).toContain("empty-scene");
    expect(codes).toContain("empty-chapter");
    expect(codes).toContain("long-paragraph");
    expect(codes).toContain("image-dpi");
    expect(issues.find((issue) => issue.code === "straight-quotes")?.fixable).toBe(true);
    expect(issues.find((issue) => issue.code === "long-paragraph")?.fixable).toBe(false);
  });

  it("turns straight quotes and double spaces into a fix the writer can undo", () => {
    const before = `She said "hello" and the lamp's  light.`;
    const after = fixMechanical(before);
    expect(after).toBe("She said “hello” and the lamp’s light.");
    expect(after).not.toBe(before);
    expect(
      preflight({
        ...clean,
        chapters: [{ title: "Chapter 1", scenes: [{ id: "s1", title: "Harbor", body: after }] }],
      }).some((issue) => issue.fixable),
    ).toBe(false);
  });

  it("writes a plain checklist for print and for the ebook stores", () => {
    const issues = preflight({ ...clean, copyright: "" });
    const lists = platformChecklist({ ...clean, copyright: "" }, issues);
    expect(lists.map((list) => list.platform)).toEqual([
      "KDP print",
      "Kindle eBook",
      "Apple, Kobo, and Google Play",
    ]);
    expect(lists[0]?.items.find((item) => item.label === "Copyright page")?.ok).toBe(false);
    expect(lists[1]?.items.find((item) => item.label === "Some text")?.ok).toBe(true);
  });
});
