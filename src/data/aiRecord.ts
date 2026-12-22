import { countWords } from "./words";
import { wordDiff, type SuggestionKind } from "./suggestions";

/**
 * One line of the record of how a book was made. It never holds a question, a reply, or a
 * sentence from the book: only what kind of help it was, how much, and when.
 */
export type RecordRow = { id: string; at: string } & (
  | {
      kind: "started";
      /** AI was already on, or had already been accepted, when the record began. */
      before?: boolean;
    }
  | { kind: "asked"; task: string; model: string; words: number }
  | { kind: "copied"; task: string; words: number }
  | {
      kind: "accepted";
      what: SuggestionKind;
      model?: string;
      /** The scene, for words that went into the manuscript. */
      place?: string;
      changes: number;
      added: number;
      removed: number;
      /** Sentences in the scene that are mostly or wholly new words. */
      sentences: number;
    }
  | { kind: "imported"; words: number }
);

type WithoutStamp<T> = T extends unknown ? Omit<T, "id" | "at"> : never;
export type RecordEvent = WithoutStamp<RecordRow>;

const KINDS = ["started", "asked", "copied", "accepted", "imported"];

/** Reads the record, oldest first. A line that cannot be read is counted, not hidden. */
export function readRecord(text: string): { rows: RecordRow[]; unreadable: number } {
  const rows = new Map<string, RecordRow>();
  let unreadable = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as RecordRow;
      if (!row.id || !KINDS.includes(row.kind) || Number.isNaN(Date.parse(row.at)))
        throw new Error();
      rows.set(row.id, row);
    } catch {
      unreadable += 1;
    }
  }
  return { rows: [...rows.values()].sort((a, b) => a.at.localeCompare(b.at)), unreadable };
}

// --- Whole sentences -----------------------------------------------------------------------

const SHORTEST = 4;

function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?…]+(?:[.!?…]+["'”’)*_\]]*|$)/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => countWords(sentence) >= SHORTEST);
}

const same = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** How many sentences of the new text are at least half new words. One that only moved is not. */
export function newSentences(before: string, after: string): number {
  const old = new Set(sentences(before).map(same));
  let found = 0;
  // Each word of the new text, and whether it was there before.
  const words = wordDiff(before, after).flatMap((part) =>
    part.kind === "removed"
      ? []
      : (part.text.match(/\S+/g) ?? []).map((word) => ({ word, fresh: part.kind === "added" })),
  );
  let at = 0;
  for (const sentence of sentences(after)) {
    const size = sentence.split(/\s+/).length;
    const first = sentence.split(/\s+/)[0]!;
    while (
      at < words.length &&
      !(
        words[at]!.word === first &&
        words
          .slice(at, at + size)
          .map((item) => item.word)
          .join(" ") === sentence.split(/\s+/).join(" ")
      )
    )
      at += 1;
    const own = words.slice(at, at + size);
    at += size;
    if (old.has(same(sentence))) continue;
    if (own.filter((item) => item.fresh).length * 2 >= size) found += 1;
  }
  return found;
}

/** The same for one suggested change, read with the rest of its paragraph. */
export function sentencesInEdit(body: string, find: string, replace: string): number {
  const at = body.indexOf(find);
  if (at < 0) return newSentences(find, replace);
  const from = body.lastIndexOf("\n\n", at) + 1;
  const end = body.indexOf("\n\n", at + find.length);
  const before = body.slice(from, end < 0 ? undefined : end);
  return newSentences(
    before,
    before.replace(find, () => replace),
  );
}

/** What went into a scene when a revision was accepted. */
export function measure(before: string, after: string) {
  let added = 0;
  let removed = 0;
  for (const part of wordDiff(before, after)) {
    if (part.kind === "added") added += countWords(part.text);
    if (part.kind === "removed") removed += countWords(part.text);
  }
  return { added, removed, sentences: newSentences(before, after) };
}

// --- The statement -------------------------------------------------------------------------

export const usedAi = (rows: RecordRow[]) =>
  rows.some((row) => row.kind === "asked" || row.kind === "accepted" || row.kind === "copied");

const THING: Record<SuggestionKind, [string, string]> = {
  "scene-edit": ["revision", "revisions"],
  "scene-new": ["new scene", "new scenes"],
  canon: ["World entry", "World entries"],
  note: ["margin note", "margin notes"],
  "plot-card": ["plot card", "plot cards"],
  "timeline-event": ["timeline event", "timeline events"],
};

const n = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

const day = (at: string) =>
  new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

/** The record in a few plain lines, for Settings and for the top of the statement. */
export function summarize(rows: RecordRow[]): string[] {
  const lines: string[] = [];
  const asked = rows.filter((row) => row.kind === "asked");
  if (asked.length) {
    const models = [...new Set(asked.map((row) => row.model))];
    lines.push(`AI was asked ${n(asked.length, "time")}, using ${models.join(", ")}.`);
  }
  const accepted = rows.filter((row) => row.kind === "accepted");
  const written = accepted.filter((row) => row.what === "scene-edit" || row.what === "scene-new");
  if (written.length) {
    const sum = (key: "added" | "removed" | "sentences" | "changes") =>
      written.reduce((total, row) => total + row[key], 0);
    lines.push(
      `${n(sum("changes"), "suggestion")} went into the manuscript: ${n(sum("added"), "word")} added and ${n(sum("removed"), "word")} taken out.`,
      sum("sentences")
        ? `${n(sum("sentences"), "sentence")} in the manuscript came mostly or wholly from AI when accepted.`
        : "None of them wrote a whole sentence.",
    );
  } else if (usedAi(rows)) lines.push("No AI suggestion was accepted into the manuscript.");
  const other = (["canon", "plot-card", "note", "timeline-event"] as const).flatMap((what) => {
    const count = accepted
      .filter((row) => row.what === what)
      .reduce((total, row) => total + row.changes, 0);
    return count ? [n(count, ...THING[what])] : [];
  });
  if (other.length) lines.push(`Accepted beside the manuscript: ${other.join(", ")}.`);
  const copied = rows.filter((row) => row.kind === "copied");
  if (copied.length)
    lines.push(
      `An AI reply was copied ${n(copied.length, "time")}. Joy does not know where it was pasted.`,
    );
  return lines;
}

/** Since when the record can speak for the project, and whether anything came before it. */
export function recordStart(rows: RecordRow[], created: string) {
  const started = rows.find((row) => row.kind === "started");
  if (!started) return null;
  const whole = Date.parse(started.at) - Date.parse(created) < 10 * 60_000 && !started.before;
  return { at: started.at, whole, before: Boolean(started.before) };
}

export interface StatementFacts {
  project: string;
  created: string;
  books: { title: string; words: number }[];
  days: Record<string, number>;
  unreadable: number;
  now: string;
}

export function statement(rows: RecordRow[], facts: StatementFacts): string {
  const start = recordStart(rows, facts.created);
  const out = ["HOW THIS BOOK WAS WRITTEN", "", `Project: ${facts.project}`];
  for (const book of facts.books) out.push(`Book: ${book.title}, ${n(book.words, "word")}`);
  out.push(`Project made: ${day(facts.created)}`, `Statement made: ${day(facts.now)}`, "");

  out.push("USE OF AI", "");
  const lines = summarize(rows);
  const span = !start
    ? ""
    : start.whole
      ? "since the project was made"
      : `since ${day(start.at)}, when this record began`;
  if (!start) out.push("The record could not be read, so it says nothing about AI.");
  else if (!lines.length) out.push(`Joy recorded no use of AI in this project ${span}.`);
  else out.push(`What Joy recorded ${span}:`, ...lines.map((line) => `- ${line}`));
  if (start && !start.whole)
    out.push(
      start.before
        ? "AI was already in use in this project before the record began. That use is not counted here."
        : "Joy cannot speak for the time before the record began.",
    );
  if (facts.unreadable)
    out.push(`${n(facts.unreadable, "line")} of the record could not be read and is not counted.`);

  const written = rows.filter(
    (row) => row.kind === "accepted" && (row.what === "scene-edit" || row.what === "scene-new"),
  );
  if (written.length) {
    out.push("", "Accepted into the manuscript:");
    for (const row of written) {
      if (row.kind !== "accepted") continue;
      out.push(
        `- ${day(row.at)}: ${n(row.changes, ...THING[row.what])}${row.place ? ` in “${row.place}”` : ""}${row.model ? `, from ${row.model}` : ""}. ${n(row.added, "word")} added, ${row.removed.toLocaleString("en-US")} taken out, ${n(row.sentences, "whole sentence")}.`,
      );
    }
  }
  const asked = new Map<string, number>();
  for (const row of rows)
    if (row.kind === "asked") {
      const key = `${row.task}, ${row.model}`;
      asked.set(key, (asked.get(key) ?? 0) + 1);
    }
  if (asked.size) {
    out.push("", "What AI was asked for:");
    for (const [key, count] of asked) out.push(`- ${key}: ${n(count, "time")}`);
  }

  const imports = rows.filter((row) => row.kind === "imported");
  if (imports.length) {
    out.push("", "BROUGHT IN FROM OTHER FILES", "");
    for (const row of imports)
      if (row.kind === "imported") out.push(`- ${day(row.at)}: ${n(row.words, "word")}`);
    out.push("Joy does not know how those words were written.");
  }

  const days = Object.entries(facts.days).sort(([a], [b]) => a.localeCompare(b));
  if (days.length) {
    out.push("", "WRITING DAYS", "", "The change in the word count on each day of work:");
    for (const [date, words] of days)
      out.push(`- ${date}: ${words > 0 ? "+" : ""}${words.toLocaleString("en-US")}`);
  }

  out.push(
    "",
    "WHAT THIS STATEMENT IS",
    "",
    "Joy, the writing program, kept this record in the project folder while the book was written. It covers AI used through Joy. It cannot see other programs, text pasted in from them, or questions asked about the project in another AI app, and it does not follow what the writer changed after accepting a suggestion. The record is an ordinary file that its owner could edit, so it supports the writer's own word and does not prove it.",
    "",
    "Signed: ______________________    Date: ______________",
    "",
  );
  return out.join("\n");
}
