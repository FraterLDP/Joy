import { NOTE_NUMBER } from "./sourceNotes";
import { Lexer, type Token, type Tokens } from "marked";

/** A stretch of prose in one style. A line break inside a paragraph is a "\n" in the text. */
export interface ProseRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline?: boolean;
  strike?: boolean;
  /** The number of a source note, set small and raised. */
  note?: number;
}

export interface ProseBlock {
  kind: "paragraph" | "heading" | "quote" | "item" | "rule" | "image";
  runs: ProseRun[];
  /** The bullet or number in front of a list item. */
  marker?: string;
  /** Where a picture is, and what it shows. */
  image?: { src: string; alt: string };
}

type Style = Omit<ProseRun, "text">;

const PLAIN: Style = { bold: false, italic: false };
/** A line a writer types by hand to mark a scene break: ***, * * *, #, ~, or ⁂. */
const TYPED_BREAK = /^(?:(?:\*\s*){3,5}|#|~|⁂)$/u;

/**
 * Reads a scene's Markdown the way the writing page does, so an export shows what the writer saw.
 * Anything it does not know is kept as plain words: an export must never lose text.
 */
export function readProse(markdown: string): ProseBlock[] {
  const out: ProseBlock[] = [];
  readBlocks(new Lexer().lex(markdown.replace(/\r\n?/g, "\n")), "paragraph", out);
  return out;
}

export function runsText(runs: ProseRun[]): string {
  return runs.map((run) => run.text).join("");
}

/** The words of a scene with no Markdown left in them. Paragraphs are a blank line apart. */
export function plainProse(markdown: string): string {
  return readProse(markdown)
    .filter((block) => block.kind !== "rule" && block.kind !== "image")
    .map((block) => runsText(block.runs))
    .join("\n\n");
}

function readBlocks(tokens: Token[], kind: "paragraph" | "quote" | "item", out: ProseBlock[]) {
  for (const token of tokens) {
    if (token.type === "space") continue;
    if (token.type === "hr") {
      out.push({ kind: "rule", runs: [] });
    } else if (token.type === "heading") {
      // A lone "#" is how many writers mark a scene break.
      if (/^#\s*$/.test(token.raw)) out.push({ kind: "rule", runs: [] });
      else add(out, "heading", inline(token.tokens ?? [], PLAIN));
    } else if (token.type === "blockquote") {
      readBlocks(token.tokens ?? [], "quote", out);
    } else if (token.type === "list") {
      const list = token as Tokens.List;
      const start = typeof list.start === "number" ? list.start : 1;
      list.items.forEach((item, index) => {
        const from = out.length;
        readBlocks(item.tokens, "item", out);
        const first = out[from];
        if (first && !first.marker) first.marker = list.ordered ? `${start + index}.` : "•";
      });
    } else if (token.type === "paragraph" || (token.type === "text" && "tokens" in token)) {
      let words: Token[] = [];
      for (const part of token.tokens ?? []) {
        const picture = part.type === "image" ? (part as Tokens.Image) : null;
        if (!picture) {
          words.push(part);
          continue;
        }
        add(out, kind, inline(words, PLAIN));
        words = [];
        const image = { src: picture.href, alt: decode(picture.text) };
        out.push({ kind: "image", runs: [], image });
      }
      add(out, kind, inline(words, PLAIN));
    } else {
      // Indented lines, tables, link definitions, and stray HTML are words on the page.
      const text = token.type === "code" ? (token as Tokens.Code).text : token.raw;
      add(out, kind, [{ text: decode(text.replace(/<\/?u>/gi, "")).trim(), ...PLAIN }]);
    }
  }
}

function add(out: ProseBlock[], kind: ProseBlock["kind"], runs: ProseRun[]) {
  const text = runsText(runs).trim();
  if (!text) return;
  if (kind === "paragraph" && TYPED_BREAK.test(text)) out.push({ kind: "rule", runs: [] });
  else out.push({ kind, runs });
}

function inline(tokens: Token[], outer: Style): ProseRun[] {
  const out: ProseRun[] = [];
  let style = outer;
  const push = (run: ProseRun) => {
    if (!run.text) return;
    const parts = run.note === undefined ? run.text.split(NOTE_NUMBER) : [];
    if (parts.length > 1) {
      // Every second part is a number that stood between the marks.
      parts.forEach((text, at) =>
        push(at % 2 ? { ...run, text, note: Number(text) } : { ...run, text }),
      );
      return;
    }
    const last = out[out.length - 1];
    if (last && sameStyle(last, run)) last.text += run.text;
    else out.push({ ...run });
  };
  for (const token of tokens) {
    const inner = "tokens" in token ? (token.tokens as Token[] | undefined) : undefined;
    if (token.type === "strong") inline(inner ?? [], { ...style, bold: true }).forEach(push);
    else if (token.type === "em") inline(inner ?? [], { ...style, italic: true }).forEach(push);
    else if (token.type === "del") inline(inner ?? [], { ...style, strike: true }).forEach(push);
    else if (token.type === "br") push({ text: "\n", ...style });
    else if (token.type === "html" && /^<u>$/i.test(token.raw))
      style = { ...style, underline: true };
    else if (token.type === "html" && /^<\/u>$/i.test(token.raw))
      style = { ...style, underline: outer.underline };
    else if (token.type === "escape" || token.type === "codespan")
      push({ text: decode((token as Tokens.Escape).text), ...style });
    else if (inner?.length) inline(inner, style).forEach(push);
    else if (token.type === "image") push({ text: (token as Tokens.Image).text, ...style });
    else push({ text: decode(token.raw), ...style });
  }
  return out;
}

function sameStyle(a: Style, b: Style): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    Boolean(a.underline) === Boolean(b.underline) &&
    Boolean(a.strike) === Boolean(b.strike) &&
    a.note === b.note
  );
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return NAMED[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** The part of some runs between two places in their joined text. */
export function sliceRuns(runs: ProseRun[], start: number, end: number): ProseRun[] {
  const out: ProseRun[] = [];
  let cursor = 0;
  for (const run of runs) {
    const runEnd = cursor + run.text.length;
    const from = Math.max(start, cursor);
    const to = Math.min(end, runEnd);
    if (from < to) out.push({ ...run, text: run.text.slice(from - cursor, to - cursor) });
    cursor = runEnd;
    if (cursor >= end) break;
  }
  return out;
}
