import nspell, { type NSpell } from "nspell";

export interface Spellchecker {
  isCorrect(word: string, ignored?: ReadonlySet<string>): boolean;
  suggest(word: string, limit?: number): string[];
}

let cached: Spellchecker | null = null;
let loading: Promise<Spellchecker> | null = null;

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

function quickCandidates(spell: NSpell, word: string): string[] {
  const lower = word.replace(APOSTROPHE, "'").toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>();
  const consider = (candidate: string) => {
    const key = candidate.toLowerCase();
    if (seen.has(key) || !spell.correct(candidate)) return;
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

export function createSpellchecker(aff: string, dic: string): Spellchecker {
  const spell = nspell(aff, dic);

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
    if (spell.correct(cleaned) || spell.correct(normalized)) return true;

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
      if (spell.correct(lower)) return true;
      const titled = lower[0]!.toUpperCase() + lower.slice(1);
      if (spell.correct(titled)) return true;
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

      for (const candidate of quickCandidates(spell, cleaned)) {
        push(candidate);
        if (results.length >= limit) return results;
      }
      for (const candidate of spell.suggest(normalized)) {
        push(candidate);
        if (results.length >= limit) return results;
      }
      return results;
    },
  };
}

export function getSpellcheckerSync(): Spellchecker | null {
  return cached;
}

export async function loadSpellchecker(): Promise<Spellchecker> {
  if (cached) return cached;
  if (!loading) {
    loading = Promise.all([
      import("@joy/dict-en/index.aff?raw"),
      import("@joy/dict-en/index.dic?raw"),
    ])
      .then(([aff, dic]) => {
        cached = createSpellchecker(aff.default, dic.default);
        return cached;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}
