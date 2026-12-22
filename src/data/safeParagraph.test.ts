import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import { describe, expect, it } from "vitest";
import { plainProse } from "./manuscriptText";
import { SafeParagraph, withoutLeadEscapes } from "./safeParagraph";
import { sameText } from "./sidecar";

const manager = new MarkdownManager({
  extensions: [StarterKit.configure({ link: false, paragraph: false }), SafeParagraph],
});

const paragraph = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("a paragraph stays a paragraph", () => {
  it.each([
    "1984. That was the year.",
    "2) Go home.",
    "- Come in, he said.",
    "+ one",
    "# not a heading",
    "> not a quote",
    "---",
    "See https://example.org/a_b_c[1] and www.a_b.org/x*y~z.",
    "Plain words - with a dash, and 3. inside.",
  ])("%s", (text) => {
    const saved = manager.serialize(paragraph(text));
    expect(manager.parse(saved)).toEqual(paragraph(text));
    expect(plainProse(saved)).toBe(text);
    if (text.startsWith(">")) return;
    // Text saved before this rule is still the same text, not a change made outside Joy.
    expect(withoutLeadEscapes(saved)).toBe(withoutLeadEscapes(text));
  });

  it("does not take an older file for an outside edit", () => {
    expect(sameText("1984\\. That was the year.", "1984. That was the year.")).toBe(true);
    expect(sameText("1984\\. That was the year.", "1985. That was the year.")).toBe(false);
  });

  it("leaves real lists and empty paragraphs as they were", () => {
    expect(manager.serialize(manager.parse("1. one\n2. two"))).toBe("1. one\n2. two");
    const blank = { type: "paragraph", content: [] };
    const doc = { type: "doc", content: [blank, blank, blank] };
    const kit = new MarkdownManager({ extensions: [StarterKit.configure({ link: false })] });
    expect(manager.serialize(doc)).toBe(kit.serialize(doc));
  });
});
