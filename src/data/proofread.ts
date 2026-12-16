import type { MentionEntry } from "./mentions";
import { punctuationSuggestions } from "./punctuation";
import type { Spellchecker } from "./spellcheck";

export type ProofreadKind = "spelling" | "punctuation";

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
