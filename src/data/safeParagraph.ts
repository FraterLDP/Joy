import { Paragraph } from "@tiptap/extension-paragraph";

/**
 * "1984. That was the year." and "- Come in, he said." are prose, but as Markdown they read
 * back as a list. A backslash keeps the paragraph a paragraph.
 */
export function escapeLead(line: string): string {
  return line
    .replace(/^(\s{0,3}\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s{0,3})(?=[-+](?:\s|$)|#{1,6}(?:\s|$)|>|=+\s*$|-+\s*$)/, "$1\\");
}

/**
 * A web address reads back exactly as it is written, backslashes too, so its underscores and
 * brackets are left bare. With them, every time the page opened it would gain more backslashes.
 */
export function plainLinks(line: string): string {
  return line.replace(/\b(?:https?:\/\/|www\.)\S+/giu, (address) =>
    address.replace(/\\([_*~[\]])/gu, "$1"),
  );
}

/** Takes those backslashes off again, to compare with text saved before Joy wrote them. */
export function withoutLeadEscapes(text: string): string {
  return text.replace(/^(\s{0,3})(\d{1,9})?\\([-+#>.)=])/gm, "$1$2$3");
}

export const SafeParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, context) {
    const written = this.parent?.(node, helpers, context) ?? "";
    if (!node?.content?.length) return written;
    return written.split("\n").map(plainLinks).map(escapeLead).join("\n");
  },
});
