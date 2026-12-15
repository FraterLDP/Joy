/** A read-only count of the manuscript. It does not change the text. */

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
const STOP = new Set(
  `a an the and or but if of to in on for with at by from as is was were be been being it its this that these those he she they we you i his her their my our your not no so than then there here when what which who whom how into over after before about up out just very had have has did do does would could should will can may might`.split(
    " ",
  ),
);
const NOT_ADVERB = new Set(
  "family early holy july lily apply reply supply rely multiply assembly anomaly belly bully ally fly monopoly italy".split(
    " ",
  ),
);
const FILTER = new Set(
  "felt saw heard watched looked noticed realized realised seemed appeared wondered thought knew decided listened touched smelled smelt tasted believed imagined remembered wanted hoped".split(
    " ",
  ),
);

export interface StyleHit {
  text: string;
  count: number;
}

export interface StyleCounts {
  words: number;
  sentences: number;
  dialogueRatio: number;
  fleschEase: number | null;
  fleschGrade: number | null;
  adverbs: StyleHit[];
  filterWords: StyleHit[];
  overused: StyleHit[];
  phrases: StyleHit[];
  longSentences: { words: number; text: string }[];
}

export interface StyleChapter {
  title: string;
  text: string;
}

export interface StyleReport {
  book: StyleCounts;
  chapters: { title: string; counts: StyleCounts }[];
}

export function flesch(
  words: number,
  sentences: number,
  syllables: number,
): { ease: number; grade: number } | null {
  if (words < 1 || sentences < 1 || syllables < 1) return null;
  const perSentence = words / sentences;
  const perWord = syllables / words;
  return {
    ease: round(206.835 - 1.015 * perSentence - 84.6 * perWord),
    grade: round(0.39 * perSentence + 11.8 * perWord - 15.59),
  };
}

export function styleReport(chapters: StyleChapter[]): StyleReport {
  const rows = chapters.map((chapter) => ({
    title: chapter.title || "Chapter",
    counts: countStyle(chapter.text),
  }));
  return { book: countStyle(chapters.map((chapter) => chapter.text).join("\n")), chapters: rows };
}

export function countStyle(text: string): StyleCounts {
  const tokens = [...text.matchAll(WORD)].map((match) => match[0]);
  const words = tokens.length;
  const sentences = splitSentences(text);
  const syllables = tokens.reduce((sum, token) => sum + syllableCount(token), 0);
  const scores = flesch(words, sentences.length, syllables);
  const dialogueWords = quotedSpans(text).reduce(
    (sum, span) => sum + (span.match(WORD)?.length ?? 0),
    0,
  );
  return {
    words,
    sentences: sentences.length,
    dialogueRatio: words ? dialogueWords / words : 0,
    fleschEase: scores?.ease ?? null,
    fleschGrade: scores?.grade ?? null,
    adverbs: ranked(tokens.filter((token) => isAdverb(token))),
    filterWords: ranked(tokens.filter((token) => FILTER.has(token.toLowerCase()))),
    overused: overusedWords(tokens),
    phrases: repeatedPhrases(tokens),
    longSentences: sentences
      .map((sentence) => ({ words: sentence.match(WORD)?.length ?? 0, text: sentence }))
      .filter((sentence) => sentence.words >= 40)
      .slice(0, 5)
      .map((sentence) => ({ words: sentence.words, text: clip(sentence.text) })),
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function syllableCount(word: string): number {
  const plain = word.toLowerCase().replace(/[^a-z]/g, "");
  if (plain.length <= 3) return 1;
  const trimmed = plain.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  return Math.max(1, trimmed.match(/[aeiouy]+/g)?.length ?? 1);
}

function isAdverb(word: string): boolean {
  const lower = word.toLowerCase();
  return lower.length >= 5 && lower.endsWith("ly") && !NOT_ADVERB.has(lower);
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => (sentence.match(WORD)?.length ?? 0) > 0);
}

function quotedSpans(text: string): string[] {
  return [...text.matchAll(/“[^”]*”|"[^"]*"|«[^»]*»/g)].map((match) => match[0]);
}

function ranked(words: string[]): StyleHit[] {
  const counts = new Map<string, number>();
  for (const word of words) {
    const key = word.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, 8);
}

function overusedWords(tokens: string[]): StyleHit[] {
  return ranked(
    tokens.filter((token) => {
      const lower = token.toLowerCase();
      return lower.length >= 4 && !STOP.has(lower) && !FILTER.has(lower);
    }),
  ).filter((hit) => hit.count >= 4);
}

function repeatedPhrases(tokens: string[]): StyleHit[] {
  const counts = new Map<string, number>();
  const lower = tokens.map((token) => token.toLowerCase());
  for (let index = 0; index + 2 < lower.length; index += 1) {
    const slice = lower.slice(index, index + 3);
    if (slice.every((word) => STOP.has(word))) continue;
    const phrase = slice.join(" ");
    counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 3)
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, 8);
}

function clip(text: string): string {
  const words = text.trim().split(/\s+/);
  return words.length > 14 ? `${words.slice(0, 14).join(" ")}…` : words.join(" ");
}
