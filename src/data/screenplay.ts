import { readProse, runsText, sliceRuns, type ProseRun } from "./manuscriptText";
import { escapeLead } from "./safeParagraph";
import type { ImportedChapter, ImportedScene } from "./importText";
import { readXml, type XmlNode } from "./scrivener";
import type { BookExport } from "./types";

/**
 * A script is written as plain paragraphs, one for each part of the page, in Fountain's
 * conventions (fountain.io). A mark in front of a paragraph says what it is when its words don't:
 * "." a scene heading, "@" a character, ">" a transition, "!" action.
 */
export type ScriptKind =
  "heading" | "action" | "character" | "parenthetical" | "dialogue" | "transition" | "centered";

export const SCRIPT_KINDS: { id: ScriptKind; name: string; mark: string }[] = [
  { id: "action", name: "Action", mark: "" },
  { id: "heading", name: "Scene heading", mark: "." },
  { id: "character", name: "Character", mark: "@" },
  { id: "dialogue", name: "Dialogue", mark: "" },
  { id: "parenthetical", name: "Parenthetical", mark: "" },
  { id: "transition", name: "Transition", mark: ">" },
];

const HEADING = /^(?:INT|EXT|EST|INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E)(?:\.|\s)/i;
const TRANSITION = /^(?:[^a-z]*\bTO:|FADE (?:IN|OUT)[.:]?|FADE TO BLACK[.:]?|CUT TO BLACK[.:]?)$/u;

/** Capitals with no sentence end: JUNE, JUNE (V.O.), OLD MAN #2. */
function namesCharacter(text: string): boolean {
  const name = text.replace(/\s*\([^)]*\)/gu, "").replace(/\s*\^$/u, "");
  return (
    name.length > 0 &&
    name.length <= 40 &&
    /\p{Lu}/u.test(name) &&
    name === name.toUpperCase() &&
    !/[.!?:;,—-]$/u.test(name)
  );
}

/** Where the words begin, after a mark that only names the kind of paragraph. */
export function markLength(text: string): number {
  if (/^\.(?=[^.\s])/u.test(text)) return 1;
  return /^[@!>]\s*/u.exec(text)?.[0].length ?? 0;
}

/** What each paragraph of a scene is, read from its words and from the one before it. */
export function scriptKinds(texts: string[]): ScriptKind[] {
  const kinds: ScriptKind[] = [];
  let speaking = false;
  for (const raw of texts) {
    const text = raw.trim();
    const kind = kindOf(text, speaking);
    // An empty paragraph waits for its words, so a new line under a name is ready for speech.
    speaking = kind === "character" || kind === "parenthetical" || (speaking && !text);
    kinds.push(kind);
  }
  return kinds;
}

function kindOf(text: string, speaking: boolean): ScriptKind {
  if (text.startsWith("!")) return "action";
  if (text.startsWith("@")) return "character";
  if (/^\.(?=[^.\s])/u.test(text)) return "heading";
  if (/^>.*<$/u.test(text)) return "centered";
  if (text.startsWith(">")) return "transition";
  if (speaking) return /^\(.*\)?$/su.test(text) ? "parenthetical" : "dialogue";
  if (HEADING.test(text)) return "heading";
  if (TRANSITION.test(text)) return "transition";
  if (namesCharacter(text)) return "character";
  return "action";
}

/** The mark a paragraph needs in front so that it reads as the kind the writer chose. */
export function withKind(text: string, kind: ScriptKind, speaking: boolean): string {
  const words = text.slice(markLength(text));
  if (kind === "parenthetical") return /^\(/u.test(words) ? words : `(${words})`;
  const bare = words.replace(/^\((.*)\)$/su, "$1");
  if (kind === "dialogue") return bare;
  if (words && kindOf(words, speaking) === kind) return words;
  const mark = kind === "action" ? "!" : SCRIPT_KINDS.find((item) => item.id === kind)!.mark;
  return !words && kind === "action" && !speaking ? "" : mark + words;
}

export interface ScriptPart {
  kind: ScriptKind;
  runs: ProseRun[];
}

const CAPITALS = new Set<ScriptKind>(["heading", "character", "transition"]);

/** A scene's paragraphs with their marks taken off and their capitals put on. */
export function readScript(markdown: string): ScriptPart[] {
  const prose = readProse(markdown).filter((block) => block.kind !== "rule" && !block.image);
  const texts = prose.map((block) => runsText(block.runs));
  const kinds = scriptKinds(texts);
  return prose.flatMap((block, index): ScriptPart[] => {
    const kind = kinds[index]!;
    const text = texts[index]!;
    const lead = text.length - text.trimStart().length;
    const from = lead + markLength(text.trimStart());
    const end = kind === "centered" ? text.trimEnd().length - 1 : text.trimEnd().length;
    // Fountain's caret for two people speaking at once is not printed.
    const caret = kind === "character" ? (/\s*\^$/u.exec(text.trimEnd())?.[0].length ?? 0) : 0;
    const runs = sliceRuns(block.runs, from, end - caret);
    if (!runsText(runs).trim()) return [];
    return [
      {
        kind,
        runs: CAPITALS.has(kind)
          ? runs.map((run) => ({ ...run, text: run.text.toUpperCase() }))
          : runs,
      },
    ];
  });
}

/* Pages */

export interface ScriptLine {
  runs: ProseRun[];
  /** Characters in from the left edge of the action, or "right" and "center". */
  at: number | "right" | "center";
}

/** Columns of 12-point Courier, ten to an inch, measured from 1.5 inches in. */
const COLUMNS: Record<ScriptKind, { at: ScriptLine["at"]; width: number }> = {
  heading: { at: 0, width: 60 },
  action: { at: 0, width: 60 },
  character: { at: 22, width: 38 },
  parenthetical: { at: 16, width: 26 },
  dialogue: { at: 10, width: 35 },
  transition: { at: "right", width: 60 },
  centered: { at: "center", width: 60 },
};

export const LINES_PER_PAGE = 54;

const plain = (text: string): ProseRun[] => [{ text, bold: false, italic: false }];

function rowsOf(part: ScriptPart): ScriptLine[] {
  const { at, width } = COLUMNS[part.kind];
  const text = runsText(part.runs);
  const rows: ScriptLine[] = [];
  let start = 0;
  for (const line of text.split("\n")) {
    let from = start;
    const end = start + line.length;
    while (end - from > width) {
      const space = text.lastIndexOf(" ", from + width);
      const cut = space > from ? space : from + width;
      rows.push({ at, runs: sliceRuns(part.runs, from, cut) });
      from = space > from ? cut + 1 : cut;
    }
    rows.push({ at, runs: sliceRuns(part.runs, from, end) });
    start = end + 1;
  }
  return rows;
}

/**
 * Breaks a script into pages. A scene heading keeps two lines under it, a character keeps the
 * first two lines of the speech, and a speech cut by the page says (MORE) and (CONT'D).
 */
export function scriptPages(scenes: ScriptPart[][]): ScriptLine[][] {
  const pages: ScriptLine[][] = [[]];
  const page = () => pages[pages.length - 1]!;
  const room = () => LINES_PER_PAGE - page().length;
  const blank: ScriptLine = { runs: [], at: 0 };
  const parts = scenes.flat();
  const gap = (lines: number) => {
    if (page().length) for (let n = 0; n < lines && room() > 0; n += 1) page().push(blank);
  };
  let index = 0;
  while (index < parts.length) {
    const part = parts[index]!;
    if (part.kind === "character") {
      const speech: { kind: ScriptKind; row: ScriptLine }[] = [];
      index += 1;
      while (parts[index]?.kind === "dialogue" || parts[index]?.kind === "parenthetical") {
        const spoken = parts[index]!;
        speech.push(...rowsOf(spoken).map((row) => ({ kind: spoken.kind, row })));
        index += 1;
      }
      const cue = rowsOf(part)[0]!;
      if (room() < 1 + 1 + Math.min(speech.length, 2)) pages.push([]);
      else gap(1);
      page().push(cue);
      while (speech.length) {
        if (speech.length <= room()) {
          page().push(...speech.splice(0).map((item) => item.row));
          break;
        }
        // One line is kept for (MORE), and a parenthetical never ends the page.
        let fits = Math.max(1, room() - 1);
        while (fits > 1 && speech[fits - 1]?.kind === "parenthetical") fits -= 1;
        page().push(...speech.splice(0, fits).map((item) => item.row));
        page().push({ runs: plain("(MORE)"), at: COLUMNS.character.at });
        pages.push([]);
        const name = runsText(cue.runs).replace(/\s*\(CONT[’']D\)$/u, "");
        page().push({ runs: plain(`${name} (CONT'D)`), at: COLUMNS.character.at });
      }
      continue;
    }
    index += 1;
    const rows = rowsOf(part);
    const before = part.kind === "heading" ? 2 : 1;
    const need = part.kind === "heading" ? before + rows.length + 3 : before + 1;
    if (page().length && room() < need) pages.push([]);
    else gap(before);
    // A paragraph never leaves one line behind or carries one over.
    while (rows.length) {
      if (room() === 0) pages.push([]);
      let fits = Math.min(rows.length, room());
      if (fits < rows.length && rows.length - fits === 1 && fits > 2) fits -= 1;
      page().push(...rows.splice(0, fits));
      if (rows.length) pages.push([]);
    }
  }
  return pages.filter((lines, at) => lines.length > 0 || at === 0);
}

export const scriptScenes = (book: BookExport): ScriptPart[][] =>
  book.chapters.flatMap((act) => act.scenes.map((scene) => readScript(scene.body)));

/** Name of the act above its first scene, only when the writer asks. TV scripts print them. */
export function withActs(book: BookExport): ScriptPart[][] {
  return book.chapters.flatMap((act) => [
    [{ kind: "centered", runs: [{ ...plain(act.title.toUpperCase())[0]!, underline: true }] }],
    ...act.scenes.map((scene) => readScript(scene.body)),
  ]);
}

export interface ScriptOptions {
  author: string;
  /** Lines for the lower left of the title page: an email, an agent. */
  contact: string;
  /** Print the names of the acts. */
  acts: boolean;
}

/* Fountain */

export function toFountain(book: BookExport, options: ScriptOptions): string {
  const head = [`Title: ${book.title}`];
  if (options.author.trim()) head.push("Credit: Written by", `Author: ${options.author.trim()}`);
  if (options.contact.trim()) {
    head.push(
      "Contact:",
      ...options.contact
        .trim()
        .split("\n")
        .map((line) => `    ${line.trim()}`),
    );
  }
  const out: string[] = [head.join("\n")];
  for (const act of book.chapters) {
    out.push(`# ${act.title}`);
    for (const scene of act.scenes) {
      const lines: string[] = [];
      let speaking = false;
      for (const part of readScript(scene.body)) {
        const words = fountainText(part.runs);
        const joined: boolean =
          speaking && (part.kind === "dialogue" || part.kind === "parenthetical");
        const text =
          part.kind === "centered"
            ? `> ${words} <`
            : part.kind === "dialogue" || part.kind === "parenthetical"
              ? words
              : withKind(words, part.kind, false);
        if (joined) lines[lines.length - 1] += `\n${text}`;
        else lines.push(text);
        speaking = part.kind === "character" || joined;
      }
      out.push(...lines);
    }
  }
  return `${out.join("\n\n")}\n`;
}

function fountainText(runs: ProseRun[]): string {
  return runs
    .map((run) => {
      const [, before = "", words = "", after = ""] =
        /^(\s*)([\s\S]*?)(\s*)$/u.exec(run.text) ?? [];
      if (!words) return run.text;
      const stars = `${run.bold ? "**" : ""}${run.italic ? "*" : ""}`;
      const line = run.underline ? "_" : "";
      const close = [...stars].reverse().join("");
      return `${before}${line}${stars}${words.replace(/([*_\\])/gu, "\\$1")}${close}${line}${after}`;
    })
    .join("");
}

/** Words as Joy keeps them in a scene: Markdown, with Fountain's own emphasis carried over. */
function joyText(text: string): string {
  return text.replace(/(^|[^\\\w])_([^_\n]+)_(?=$|\W)/gu, "$1<u>$2</u>");
}

/** Reads a Fountain file. Sections (#) become acts, and each scene heading starts a scene. */
export function readFountain(source: string): { title: string; chapters: ImportedChapter[] } {
  let text = source.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  let title = "";
  if (/^[A-Za-z][\w ]*:(?:\s|$)/u.test(text) && !TRANSITION.test(text.split("\n")[0]!.trim())) {
    const end = text.search(/\n[ \t]*\n/u);
    const head = end < 0 ? text : text.slice(0, end);
    title = (/^Title:[ \t]*\n?[ \t]*(.*)$/imu.exec(head)?.[1] ?? "").replace(/[*_]/gu, "").trim();
    text = end < 0 ? "" : text.slice(end);
  }
  // Notes and the parts a writer cut are not on the page.
  text = text.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/\[\[[\s\S]*?\]\]/gu, "");
  const build = scriptBuilder();
  for (const block of text.split(/\n[ \t]*\n+/u)) {
    let lines = block.split("\n").filter((line) => line.trim());
    while (lines.length && /^\s*(?:#|=)/u.test(lines[0]!)) {
      const line = lines.shift()!.trim();
      const section = /^#\s*(.+)$/u.exec(line);
      if (section?.[1] && !line.startsWith("##")) build.act(section[1].trim());
      else if (/^=[^=]/u.test(line)) build.synopsis(line.slice(1).trim());
    }
    const first = lines[0]?.trim();
    if (!first) continue;
    if (lines.length > 1 && kindOf(first, false) === "character") {
      build.add("character", joyText(first));
      let speech: string[] = [];
      const say = () => {
        if (speech.length) build.add("dialogue", joyText(speech.join(" ")));
        speech = [];
      };
      for (const line of lines.slice(1)) {
        if (/^\(.*\)$/u.test(line.trim())) {
          say();
          build.add("parenthetical", joyText(line.trim()));
        } else speech.push(line.trim());
      }
      say();
      continue;
    }
    lines = lines.map((line) => line.trimEnd());
    const kind = kindOf(first, false);
    // Capitals with nothing said under them are action, such as SILENCE.
    const words = joyText(lines.map((line) => line.trim()).join("\n"));
    if (kind === "character" && !first.startsWith("@")) build.add("action", words);
    else build.add(kind, words);
  }
  return { title, chapters: build.done() };
}

/** Collects paragraphs into acts and scenes, for any kind of script file. */
function scriptBuilder() {
  const acts: { title: string; scenes: (ImportedScene & { lines: string[] })[] }[] = [];
  let speaking = false;
  const act = (title: string) => acts.push({ title, scenes: [] });
  const scene = (title: string) => {
    if (!acts.length) act("Act 1");
    acts[acts.length - 1]!.scenes.push({ title, body: "", lines: [] });
  };
  const last = () => acts[acts.length - 1]?.scenes.at(-1);
  return {
    act(title: string) {
      speaking = false;
      act(title);
    },
    synopsis(text: string) {
      const open = last();
      if (open) open.synopsis = [open.synopsis, text].filter(Boolean).join(" ");
    },
    add(kind: ScriptKind, words: string) {
      const bare = words.slice(markLength(words)).trim();
      if (!bare) return;
      if (kind === "heading") {
        const count = acts.reduce((sum, item) => sum + item.scenes.length, 0);
        scene(bare.replace(/\s*#[^#]*#$/u, "").replace(/[*_<>/]/gu, "") || `Scene ${count + 1}`);
      } else if (!last() || acts[acts.length - 1]!.scenes.length === 0) scene("Opening");
      const text = kind === "heading" ? bare.replace(/\s*#[^#]*#$/u, "") : bare;
      const line =
        kind === "centered"
          ? words
          : kind === "dialogue" && !speaking
            ? withKind(text, "action", false)
            : withKind(text, kind, speaking);
      speaking = kind === "character" || kind === "parenthetical";
      last()!.lines.push(line.replace(/\n/gu, "  \n"));
    },
    done(): ImportedChapter[] {
      return acts
        .filter((item) => item.scenes.length)
        .map((item) => ({
          title: item.title,
          body: "",
          scenes: item.scenes.map(({ lines, ...rest }) => ({
            ...rest,
            body: lines.map(escapeLead).join("\n\n"),
          })),
        }));
    },
  };
}

/* Final Draft */

const FDX_TYPE: Record<ScriptKind, string> = {
  heading: "Scene Heading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  centered: "Action",
};

export function toFinalDraft(book: BookExport, options: ScriptOptions): string {
  const rows: string[] = [];
  const paragraph = (type: string, runs: ProseRun[], more = "") =>
    `<Paragraph${more} Type="${type}">${runs
      .map((run) => {
        const style = [run.bold && "Bold", run.italic && "Italic", run.underline && "Underline"]
          .filter(Boolean)
          .join("+");
        return `<Text${style ? ` Style="${style}"` : ""}>${xml(run.text)}</Text>`;
      })
      .join("")}</Paragraph>`;
  for (const scene of options.acts ? withActs(book) : scriptScenes(book)) {
    for (const part of scene) {
      const more = part.kind === "centered" ? ` Alignment="Center"` : "";
      rows.push(paragraph(FDX_TYPE[part.kind], part.runs, more));
    }
  }
  const centered = ` Alignment="Center"`;
  const page = [
    paragraph("Action", plain(book.title.toUpperCase()), centered),
    ...(options.author.trim()
      ? [
          paragraph("Action", plain("Written by"), centered),
          paragraph("Action", plain(options.author.trim()), centered),
        ]
      : []),
    ...options.contact
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => paragraph("Action", plain(line))),
  ];
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>\n<FinalDraft DocumentType="Script" Template="No" Version="1">\n<Content>\n${rows.join("\n")}\n</Content>\n<TitlePage>\n<Content>\n${page.join("\n")}\n</Content>\n</TitlePage>\n</FinalDraft>\n`;
}

function xml(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

const child = (parent: XmlNode | undefined, tag: string) =>
  parent?.children.find((item) => item.tag === tag);

/** Reads a Final Draft file. Each scene heading starts a scene, and "New Act" starts an act. */
export function readFinalDraft(source: string): { title: string; chapters: ImportedChapter[] } {
  const root = child(readXml(source), "FinalDraft");
  if (!root) throw new Error("That is not a Final Draft script.");
  const words = (paragraph: XmlNode) =>
    paragraph.children
      .filter((item) => item.tag === "Text")
      .map((item) => {
        const style = item.attributes.Style ?? "";
        return {
          text: item.text,
          bold: style.includes("Bold"),
          italic: style.includes("Italic"),
          underline: style.includes("Underline"),
        };
      });
  const known = Object.entries(FDX_TYPE) as [ScriptKind, string][];
  const build = scriptBuilder();
  for (const paragraph of child(root, "Content")?.children ?? []) {
    if (paragraph.tag !== "Paragraph") continue;
    const type = paragraph.attributes.Type ?? "Action";
    const runs = words(paragraph);
    const text = runsText(runs).trim();
    if (!text) continue;
    if (type === "New Act") {
      build.act(text);
      continue;
    }
    const kind = known.find(([, name]) => name === type)?.[0] ?? "action";
    build.add(kind, joyText(fountainText(runs)).replace(/\n/gu, " "));
  }
  const cover = child(child(root, "TitlePage"), "Content");
  const title = cover?.children.map((item) => runsText(words(item)).trim()).find(Boolean);
  return { title: title ?? "", chapters: build.done() };
}
