import type { JSONContent } from "@tiptap/core";
import type { MarginNote } from "./types";

/**
 * Marks the words each margin note quotes, in a page read from its Markdown file. Markdown does
 * not carry the marks. A note whose words are gone, or stand in two places, is left unmarked.
 */
export function anchorNotes(page: JSONContent, notes: MarginNote[]): JSONContent {
  const blocks: JSONContent[] = [];
  const collect = (node: JSONContent) => {
    if (node.content?.some((child) => child.type === "text")) blocks.push(node);
    else node.content?.forEach(collect);
  };
  const next = structuredClone(page);
  collect(next);
  for (const note of notes) {
    const quote = note.quote.trim();
    if (!quote) continue;
    const found = blocks.flatMap((block) => {
      const text = textOf(block);
      const at = text.indexOf(quote);
      if (at < 0) return [];
      return text.indexOf(quote, at + 1) < 0 ? [{ block, at }] : [null, null];
    });
    const place = found.length === 1 ? found[0] : null;
    if (place) mark(place.block, place.at, place.at + quote.length, note.id);
  }
  return next;
}

/** One character for a line break, so places in the text match places in the page. */
function textOf(block: JSONContent): string {
  return (block.content ?? []).map((child) => child.text ?? "\n").join("");
}

function mark(block: JSONContent, from: number, to: number, noteId: string) {
  let cursor = 0;
  block.content = (block.content ?? []).flatMap((child) => {
    const text = child.text ?? "\n";
    const start = Math.max(0, from - cursor);
    const end = Math.min(text.length, to - cursor);
    cursor += text.length;
    if (child.type !== "text" || start >= end) return [child];
    if (child.marks?.some((item) => item.type === "marginNote")) return [child];
    const marks = [...(child.marks ?? []), { type: "marginNote", attrs: { noteId } }];
    return [
      { ...child, text: text.slice(0, start) },
      { ...child, text: text.slice(start, end), marks },
      { ...child, text: text.slice(end) },
    ].filter((part) => part.text);
  });
}
