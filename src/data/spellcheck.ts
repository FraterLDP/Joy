import nspell, { type NSpell } from "nspell";
import type { SpellingVariety } from "./types";

export interface Spellchecker {
  isCorrect(word: string, ignored?: ReadonlySet<string>): boolean;
  suggest(word: string, limit?: number): string[];
}

const loaded = new Map<SpellingVariety, Spellchecker>();
const loading = new Map<SpellingVariety, Promise<Spellchecker>>();

const ROMAN = /^[IVXLCDM]+$/;
const APOSTROPHE = /['’]/g;
const POSSESSIVE_END = /['’]s$/i;

function normalizeKey(word: string): string {
  return word.replace(APOSTROPHE, "'").toLowerCase();
}

function stripOuterQuotes(word: string): string {
  return word.replace(/^['’"“”]+|['’"“”]+$/gu, "");
}

function matchCase(source: string, suggestion: string): string {
  if (!source || !suggestion) return suggestion;
  if (source.length > 1 && source === source.toUpperCase() && source !== source.toLowerCase()) {
    return suggestion.toUpperCase();
  }
  if (source[0] === source[0]?.toUpperCase() && source[0] !== source[0]?.toLowerCase()) {
    return suggestion[0]!.toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

function quickCandidates(correct: (word: string) => boolean, word: string): string[] {
  const lower = word.replace(APOSTROPHE, "'").toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  const consider = (candidate: string) => {
    const key = candidate.toLowerCase();
    if (seen.has(key) || !correct(candidate)) return;
    seen.add(key);
    out.push(candidate);
  };

  // Single missing apostrophe for common English contractions (e.g. dont -> don't, youre -> you're).
  if (!lower.includes("'") && lower.length >= 3 && lower.length <= 12) {
    for (let i = Math.max(1, lower.length - 3); i < lower.length; i += 1) {
      consider(`${lower.slice(0, i)}'${lower.slice(i)}`);
    }
  }

  // Adjacent letter transpositions (e.g. teh -> the, recieve -> receive).
  if (lower.length >= 2 && lower.length <= 20) {
    for (let i = 0; i < lower.length - 1; i += 1) {
      if (lower[i] === lower[i + 1]) continue;
      const swapped = `${lower.slice(0, i)}${lower[i + 1]}${lower[i]}${lower.slice(i + 2)}`;
      consider(swapped);
    }
  }

  return out;
}

/** A word is right when any of the dictionaries has it. */
export function createSpellchecker(...dictionaries: NSpell[]): Spellchecker {
  const correct = (word: string) =>
    dictionaries.some((item) => item.correct(word)) ||
    // The dictionaries list “cafe” and “naive” without their accents.
    (/[^\p{ASCII}]/u.test(word) &&
      dictionaries.some((item) => item.correct(word.normalize("NFD").replace(/\p{M}/gu, ""))));
  const suggestions = (word: string): string[] => {
    const lists = dictionaries.map((item) => item.suggest(word));
    const longest = Math.max(0, ...lists.map((list) => list.length));
    return Array.from({ length: longest }, (_, index) =>
      lists.flatMap((list) => list[index] ?? []),
    ).flat();
  };

  const checkSingle = (token: string, ignored?: ReadonlySet<string>): boolean => {
    const cleaned = stripOuterQuotes(token);
    if (!cleaned || cleaned.length <= 1) return true;
    if (/\d/.test(cleaned)) return true;
    if (
      cleaned.length <= 5 &&
      cleaned === cleaned.toUpperCase() &&
      cleaned !== cleaned.toLowerCase()
    ) {
      return true;
    }
    if (ROMAN.test(cleaned) && cleaned.length <= 6) return true;

    const normalized = cleaned.replace(APOSTROPHE, "'");
    const lower = normalized.toLowerCase();

    if (ignored?.has(lower)) return true;
    if (correct(cleaned) || correct(normalized)) return true;

    // Possessives: "Kaelen's", "harbor's", "Voss'"
    if (POSSESSIVE_END.test(normalized)) {
      const base = normalized.slice(0, -2);
      if (base.length > 0 && checkSingle(base, ignored)) return true;
    }
    if (token.endsWith("'") || token.endsWith("’")) {
      const base = stripOuterQuotes(token);
      if (base && base !== token && checkSingle(base, ignored)) return true;
    }

    // All-caps headings/dialogue like "CHAPTER" or "HARBOR".
    if (cleaned === cleaned.toUpperCase() && cleaned !== cleaned.toLowerCase()) {
      if (correct(lower)) return true;
      const titled = lower[0]!.toUpperCase() + lower.slice(1);
      if (correct(titled)) return true;
    }

    // Hyphenated compounds like "well-worn" or "salt-glass".
    if (cleaned.includes("-")) {
      const parts = cleaned.split("-").filter(Boolean);
      if (parts.length > 1 && parts.every((part) => checkSingle(part, ignored))) {
        return true;
      }
    }

    return false;
  };

  return {
    isCorrect(word: string, ignored?: ReadonlySet<string>): boolean {
      return checkSingle(word, ignored);
    },
    suggest(word: string, limit = 5): string[] {
      const cleaned = stripOuterQuotes(word);
      if (!cleaned) return [];
      const normalized = cleaned.replace(APOSTROPHE, "'");
      const seen = new Set<string>();
      const results: string[] = [];

      const push = (candidate: string) => {
        const formatted = matchCase(cleaned, candidate);
        const key = normalizeKey(formatted);
        if (seen.has(key) || key === normalizeKey(cleaned)) return;
        seen.add(key);
        results.push(formatted);
      };

      for (const candidate of quickCandidates(correct, cleaned)) {
        push(candidate);
        if (results.length >= limit) return results;
      }
      for (const candidate of suggestions(normalized)) {
        push(candidate);
        if (results.length >= limit) return results;
      }
      return results;
    },
  };
}

export function getSpellcheckerSync(variety: SpellingVariety = "any"): Spellchecker | null {
  return loaded.get(variety) ?? null;
}

type Dictionary = Promise<{ default: string }[]>;
const american = (): Dictionary =>
  Promise.all([import("@joy/dict-en/index.aff?raw"), import("@joy/dict-en/index.dic?raw")]);
const british = (): Dictionary =>
  Promise.all([import("@joy/dict-en-gb/index.aff?raw"), import("@joy/dict-en-gb/index.dic?raw")]);

export function loadSpellchecker(variety: SpellingVariety = "any"): Promise<Spellchecker> {
  const running = loading.get(variety);
  if (running) return running;
  const wanted =
    variety === "american"
      ? [american()]
      : variety === "british"
        ? [british()]
        : [american(), british()];
  const next = Promise.all(wanted)
    .then((files) => {
      const made = createSpellchecker(
        ...files.map(([aff, dic]) => nspell(aff!.default, dic!.default)),
      );
      loaded.set(variety, made);
      return made;
    })
    .catch((error: unknown) => {
      loading.delete(variety);
      throw error;
    });
  loading.set(variety, next);
  return next;
}
