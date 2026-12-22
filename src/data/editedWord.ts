import { htmlToMarkdown, wordToHtml } from "./importText";

export interface WordComment {
  author: string;
  text: string;
  /** The words the comment points at, with no Markdown in them. */
  quote: string;
  /** The paragraph it sits in, to tell two uses of the same words apart. */
  paragraph: string;
  created: string;
}

export interface WordChange {
  author: string;
  kind: "added" | "removed";
  text: string;
}

export interface EditedWord {
  /** The text with every tracked change taken. */
  markdown: string;
  comments: WordComment[];
  /** What the editor's Track Changes recorded. Empty when it was off. */
  changes: WordChange[];
}

/*
 * Word keeps tracked changes and comment ranges around the text. Each edge is swapped for a
 * private-use mark before the file is converted, so the edges travel through with the words.
 */
const OPEN = "\ue000";
const CLOSE = "\ue001";
const MARK = /\ue000([aAdDcC])(\d+)\ue001/g;
const MARKS = "(?:\ue000[aAdDcC]\\d+\ue001)+";

const markRun = (kind: string, id: number | string) =>
  `<w:r><w:t xml:space="preserve">${OPEN}${kind}${id}${CLOSE}</w:t></w:r>`;

function attribute(tag: string, name: string): string {
  const value = new RegExp(`\\bw:${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Puts the marks into a document's XML and lists who made each tracked change. */
export function markEdits(xml: string): { xml: string; authors: string[] } {
  const authors: string[] = [];
  const open: number[] = [];
  const marked = xml
    .replace(/<w:commentRange(Start|End)\b[^>]*\/>/g, (tag, edge: string) =>
      markRun(edge === "Start" ? "c" : "C", Number(attribute(tag, "id")) || 0),
    )
    .replace(/<w:delText\b/g, "<w:t")
    .replace(/<\/w:delText>/g, "</w:t>")
    // A self-closing <w:ins/> or <w:del/> is about formatting or a table row, not words.
    .replace(
      /<(\/?)w:(ins|del|moveTo|moveFrom)(?=[\s>])([^>]*)>/g,
      (tag, closing: string, name: string) => {
        if (tag.endsWith("/>")) return tag;
        const kind = name === "ins" || name === "moveTo" ? "a" : "d";
        if (closing) return `</w:ins>${markRun(kind.toUpperCase(), open.pop() ?? 0)}`;
        const id = authors.push(attribute(tag, "author")) - 1;
        open.push(id);
        return `${markRun(kind, id)}<w:ins w:id="${id}">`;
      },
    );
  return { xml: marked, authors };
}

interface CommentNote {
  author: string;
  text: string;
  created: string;
}

export function readComments(xml: string): Map<number, CommentNote> {
  const found = new Map<number, CommentNote>();
  for (const match of xml.matchAll(/<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g)) {
    const text = (match[2] ?? "")
      .split(/<\/w:p>/)
      .map((part) =>
        [...part.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((run) => run[1]).join(""),
      )
      .filter((part) => part.trim())
      .join("\n");
    found.set(Number(attribute(match[1] ?? "", "id")) || 0, {
      author: attribute(match[1] ?? "", "author"),
      text: attribute(`w:t="${text.replace(/"/g, "&quot;")}"`.replace(/^/, " "), "t"),
      created: attribute(match[1] ?? "", "date"),
    });
  }
  return found;
}

const bare = (text: string) =>
  text
    .replace(MARK, "")
    .replace(/<\/?u>/g, "")
    .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, "$1")
    .replace(/(?<!\\)\*+/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Turns marked Markdown into the finished text, the comments, and the list of changes. */
export function resolveEdits(
  marked: string,
  authors: string[],
  notes: Map<number, CommentNote>,
): EditedWord {
  // A mark in the middle of italics splits them in two. Join them again.
  let text = marked;
  for (let pass = 0; pass < 2; pass += 1) {
    text = text.replace(
      new RegExp(`(?<=[^\\s*])(\\*{1,3})(\\s*${MARKS}\\s*)\\1(?=[^\\s*])`, "g"),
      "$2",
    );
  }
  const changes: WordChange[] = [];
  let out = "";
  let last = 0;
  let removing = 0;
  const added = new Map<number, number>();
  const removed = new Map<number, string>();
  const ranges = new Map<number, { from: number; to: number }>();
  const take = (piece: string) => {
    if (removing === 0) {
      out += piece;
      return;
    }
    for (const id of removed.keys()) removed.set(id, removed.get(id)! + piece);
    // A struck-out word can hold one end of an italic phrase. The mark stays.
    const stars = piece.match(/(?<!\\)\*+/g) ?? [];
    if (stars.length % 2 === 1) out += stars[stars.length - 1];
  };
  for (const match of text.matchAll(MARK)) {
    take(text.slice(last, match.index));
    last = match.index + match[0].length;
    const id = Number(match[2]);
    switch (match[1]) {
      case "a":
        if (removing === 0) added.set(id, out.length);
        break;
      case "A":
        if (added.has(id)) {
          const words = bare(out.slice(added.get(id)));
          if (words) changes.push({ author: authors[id] ?? "", kind: "added", text: words });
        }
        break;
      case "d":
        removing += 1;
        removed.set(id, "");
        break;
      case "D": {
        removing = Math.max(0, removing - 1);
        const words = bare(removed.get(id) ?? "");
        removed.delete(id);
        if (words) changes.push({ author: authors[id] ?? "", kind: "removed", text: words });
        break;
      }
      case "c":
        ranges.set(id, { from: out.length, to: out.length });
        break;
      case "C":
        if (ranges.has(id)) ranges.get(id)!.to = out.length;
        break;
    }
  }
  take(text.slice(last));

  const comments: WordComment[] = [];
  for (const [id, note] of notes) {
    const range = ranges.get(id);
    if (!note.text.trim() || !range) continue;
    const start = out.lastIndexOf("\n\n", range.from) + 1;
    const end = out.indexOf("\n\n", range.from);
    const paragraph = bare(out.slice(start, end < 0 ? undefined : end));
    const quote = bare(out.slice(range.from, range.to).split("\n\n")[0] ?? "");
    comments.push({
      author: note.author,
      text: note.text.trim(),
      quote: quote || paragraph.slice(0, 80),
      paragraph,
      created: note.created,
    });
  }
  const markdown = out
    .replace(/(\S) {2,}(?=\S)/g, "$1 ")
    .replace(/(^|\s)(?:\*{2}|\*{4}|\*{6})(?=\s|$)/gm, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { markdown, comments, changes };
}

/** Reads a Word file that came back from an editor. Nothing leaves this computer. */
export async function readEditedWord(data: ArrayBuffer): Promise<EditedWord> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data);
  const page = zip.file("word/document.xml");
  if (!page) throw new Error("That file is not a Word document.");
  const { xml, authors } = markEdits(await page.async("string"));
  zip.file("word/document.xml", xml);
  const notes = readComments((await zip.file("word/comments.xml")?.async("string")) ?? "");
  const html = await wordToHtml(await zip.generateAsync({ type: "arraybuffer" }));
  return resolveEdits(htmlToMarkdown(html), authors, notes);
}
