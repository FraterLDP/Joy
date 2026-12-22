import type { MentionEntry } from "./mentions";
import type { GrammarIssue } from "./grammar";
import { punctuationSuggestions } from "./punctuation";
import type { Spellchecker } from "./spellcheck";

export type ProofreadKind = "spelling" | "punctuation" | "grammar";

export interface ProofreadIssue {
  kind: ProofreadKind;
  /** Visible underline range relative to the checked block text. */
  from: number;
  to: number;
  /** Exact edit range relative to the checked block text. */
  replaceFrom: number;
  replaceTo: number;
  word: string;
  reason: string;
  /** Present for punctuation fixes; spelling suggestions are computed lazily on demand. */
  replacement?: string;
  /** Present for grammar: every fix on offer, best first. */
  replacements?: string[];
}

const WORD_RE = /[\p{L}]+(?:['’-][\p{L}]+)*/gu;
const URL_OR_EMAIL_RE = /(?:https?:\/\/\S+|www\.\S+|\S+@\S+\.\S+)/giu;

export function normalizeDictionary(words: readonly string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of words) {
    const trimmed = raw.trim().replace(/^['’"“”]+|['’"“”]+$/gu, "");
    if (!trimmed) continue;
    const key = trimmed.replace(/['’]/g, "'").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
  }
  return clean;
}

export function buildIgnoredSet(
  dictionary: readonly string[] = [],
  mentions: readonly MentionEntry[] = [],
): Set<string> {
  const ignored = new Set<string>();
  const addPhrase = (phrase: string) => {
    const normalized = phrase.trim().replace(/['’]/g, "'").toLowerCase();
    if (!normalized) return;
    ignored.add(normalized);
    for (const token of normalized.match(/[\p{L}]+(?:['’-][\p{L}]+)*/gu) ?? []) {
      ignored.add(token);
      if (token.includes("-")) {
        for (const part of token.split("-")) {
          if (part) ignored.add(part);
        }
      }
    }
  };
  for (const word of dictionary) addPhrase(word);
  for (const entry of mentions) {
    addPhrase(entry.name);
    for (const alias of entry.aliases) addPhrase(alias);
  }
  return ignored;
}

export interface CapitalisedWord {
  key: string;
  /** It stands where an ordinary word would be lower case. */
  midSentence: boolean;
}

export function capitalisedWords(text: string): CapitalisedWord[] {
  const words: CapitalisedWord[] = [];
  for (const match of text.matchAll(/(?<![\p{L}'’-])\p{Lu}\p{Ll}+(?:['’-]\p{L}+)*/gu)) {
    words.push({
      key: match[0]
        .replace(/['’]s$/u, "")
        .replace(/['’]/g, "'")
        .toLowerCase(),
      midSentence: /[\p{Ll},;][ \t]+$/u.test(text.slice(Math.max(0, match.index - 4), match.index)),
    });
  }
  return words;
}

/**
 * A capitalised word used three times, at least once in the middle of a sentence, is a name
 * the writer made up and not a slip.
 */
export function likelyNames(blocks: Iterable<readonly CapitalisedWord[]>): Set<string> {
  const counts = new Map<string, { total: number; mid: boolean }>();
  for (const block of blocks) {
    for (const word of block) {
      const seen = counts.get(word.key) ?? { total: 0, mid: false };
      seen.total += 1;
      seen.mid ||= word.midSentence;
      counts.set(word.key, seen);
    }
  }
  return new Set([...counts].filter(([, seen]) => seen.total >= 3 && seen.mid).map(([key]) => key));
}

/** Spacing first, then grammar, then spelling. Two marks never share a word. */
export function withGrammar(
  issues: readonly ProofreadIssue[],
  grammar: readonly GrammarIssue[],
  text: string,
  ignored?: ReadonlySet<string>,
): ProofreadIssue[] {
  if (grammar.length === 0) return [...issues];
  const overlaps = (a: { from: number; to: number }, b: { from: number; to: number }) =>
    a.from < b.to && a.to > b.from;
  const spacing = issues.filter((item) => item.kind === "punctuation");
  const kept = grammar.filter(
    (item) =>
      !spacing.some((other) => overlaps(item, other)) &&
      !ignored?.has(text.slice(item.from, item.to).replace(/['’]/g, "'").toLowerCase()),
  );
  const rest = issues.filter(
    (item) => item.kind === "punctuation" || !kept.some((other) => overlaps(item, other)),
  );
  return [
    ...rest,
    ...kept.map((item) => ({
      kind: "grammar" as const,
      from: item.from,
      to: item.to,
      replaceFrom: item.from,
      replaceTo: item.to,
      word: text.slice(item.from, item.to),
      reason: item.reason,
      replacements: item.replacements,
    })),
  ].sort((a, b) => a.from - b.from || a.to - b.to);
}

export function proofreadText(
  text: string,
  spell: Spellchecker | null,
  ignored?: ReadonlySet<string>,
  wordCache?: Map<string, boolean>,
  checkParagraphEnd = false,
): ProofreadIssue[] {
  if (!text.trim()) return [];
  const issues: ProofreadIssue[] = [];

  const skippedRanges: [number, number][] = [];
  for (const match of text.matchAll(URL_OR_EMAIL_RE)) {
    const start = match.index;
    skippedRanges.push([start, start + match[0].length]);
  }
  const inSkipped = (start: number, end: number) =>
    skippedRanges.some(([s, e]) => start < e && end > s);

  const punct = punctuationSuggestions(text);
  for (let i = 0; i < punct.length; i += 1) {
    const item = punct[i]!;
    if (inSkipped(item.from, item.to)) continue;
    if (item.from < item.to) {
      const next = punct[i + 1];
      const touchesNext = next !== undefined && next.from <= item.to + 1;
      const to = touchesNext ? item.to : Math.min(text.length, item.to + 1);
      issues.push({
        kind: "punctuation",
        from: item.from,
        to,
        replaceFrom: item.from,
        replaceTo: item.to,
        word: text.slice(item.from, to),
        reason: item.reason,
        replacement: item.replacement,
      });
    } else {
      const from = Math.max(0, item.from - 1);
      const after = text.slice(item.to).match(/^[\p{L}]+/u)?.[0] ?? "";
      const to = Math.min(text.length, item.to + Math.max(1, after.length));
      if (to <= from) continue;
      issues.push({
        kind: "punctuation",
        from,
        to,
        replaceFrom: item.from,
        replaceTo: item.to,
        word: text.slice(from, to),
        reason: item.reason,
        replacement: item.replacement,
      });
    }
  }

  if (spell) {
    for (const match of text.matchAll(WORD_RE)) {
      const word = match[0];
      const start = match.index;
      const end = start + word.length;
      if (inSkipped(start, end)) continue;
      // Avoid overlapping a punctuation decoration on the same characters.
      if (issues.some((issue) => start < issue.to && end > issue.from)) continue;
      let ok = wordCache?.get(word);
      if (ok === undefined) {
        ok = spell.isCorrect(word, ignored);
        wordCache?.set(word, ok);
      }
      if (!ok) {
        issues.push({
          kind: "spelling",
          from: start,
          to: end,
          replaceFrom: start,
          replaceTo: end,
          word,
          reason: "Possible misspelling",
        });
      }
    }
  }

  if (checkParagraphEnd) {
    const paragraph = text.trimEnd();
    const lastWord = paragraph.match(/[\p{L}\p{N}]+$/u);
    const from = lastWord?.index;
    if (
      lastWord &&
      from !== undefined &&
      /^\s*\p{Lu}/u.test(paragraph) &&
      (paragraph.match(WORD_RE)?.length ?? 0) >= 4 &&
      !inSkipped(from, paragraph.length) &&
      !issues.some((issue) => issue.to > from)
    ) {
      issues.push({
        kind: "punctuation",
        from,
        to: paragraph.length,
        replaceFrom: paragraph.length,
        replaceTo: paragraph.length,
        word: lastWord[0],
        reason: "Possible missing sentence-ending punctuation",
        replacement: ".",
      });
    }
  }

  return issues.sort((a, b) => a.from - b.from || a.to - b.to);
}
