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

/** Takes those backslashes off again, to compare with text saved before Joy wrote them. */
export function withoutLeadEscapes(text: string): string {
  return text.replace(/^(\s{0,3})(\d{1,9})?\\([-+#>.)=])/gm, "$1$2$3");
}

export const SafeParagraph = Paragraph.extend({
  renderMarkdown(node, helpers, context) {
    const written = this.parent?.(node, helpers, context) ?? "";
    if (!node?.content?.length) return written;
    return written.split("\n").map(escapeLead).join("\n");
  },
});
