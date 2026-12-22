import { IRREGULAR } from "./irregular";

export type WordKind = "n" | "v" | "a" | "r";

export interface Meaning {
  kind: WordKind;
  meaning: string;
  /** Words with this very meaning. */
  same: string[];
  /** Words close to it. */
  near: string[];
  opposite: string[];
}

export interface Thesaurus {
  lookUp(word: string): Meaning[];
}

type Form = "base" | "past" | "participle" | "ing" | "s" | "er" | "est";

/** Reads the word list. A line is only split when its word is asked for. */
export function readThesaurus(text: string): Thesaurus {
  // Git gives this file Windows line endings when Joy is built on Windows.
  const [meanings = "", index = ""] = text.replaceAll("\r\n", "\n").split("\n\n");
  const lines = meanings.split("\n");
  const words = new Map<string, string>();
  for (const line of index.split("\n")) {
    const bar = line.indexOf("|");
    if (bar < 0) continue;
    const word = line.slice(0, bar);
    const ids = line.slice(bar + 1);
    const before = words.get(word);
    words.set(word, before ? `${before},${ids}` : ids);
  }
  const wordsOf = (id: string) => (lines[parseInt(id, 36)] ?? "").split("|")[1]?.split(",") ?? [];
  const list = (value: string | undefined) => (value ? value.split(",") : []);

  return {
    lookUp(asked) {
      const word = asked.trim().toLowerCase().replaceAll("’", "'");
      const cased = caseLike(asked.trim());
      const found: Meaning[] = [];
      const seen = new Set<string>();
      for (const { base, form } of baseForms(word)) {
        for (const id of list(words.get(base))) {
          const [kind, same, near, opposite, meaning] = (lines[parseInt(id, 36)] ?? "").split("|");
          if (!kind || seen.has(id) || !fits(kind as WordKind, form)) continue;
          seen.add(id);
          const dress = (items: string[]) =>
            [...new Set(items)]
              .filter((item) => item !== base)
              .map((item) => cased(inflect(item, form)));
          const row: Meaning = {
            kind: kind as WordKind,
            meaning: meaning ?? "",
            same: dress(list(same)),
            near: dress(
              list(near)
                .flatMap(wordsOf)
                .filter((item) => !list(same).includes(item)),
            ).slice(0, 24),
            opposite: dress(list(opposite)),
          };
          if (row.same.length + row.near.length + row.opposite.length) found.push(row);
        }
      }
      return found.slice(0, 14);
    },
  };
}

function fits(kind: WordKind, form: Form): boolean {
  if (form === "base") return true;
  if (form === "s") return kind === "n" || kind === "v";
  if (form === "er" || form === "est") return kind === "a";
  return kind === "v";
}

/** The dictionary words this may be a form of, the word itself first. */
export function baseForms(word: string): { base: string; form: Form }[] {
  const forms: { base: string; form: Form }[] = [{ base: word, form: "base" }];
  const add = (base: string, form: Form) => {
    if (base.length > 1) forms.push({ base, form });
  };
  for (const [base, past, participle] of IRREGULAR) {
    if (past === word && base !== word) add(base, "past");
    else if (participle === word && base !== word) add(base, "participle");
  }
  const strip = (ending: string, form: Form) => {
    if (!word.endsWith(ending)) return;
    const stem = word.slice(0, -ending.length);
    add(`${stem}e`, form);
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1), form);
    add(stem, form);
    if (stem.endsWith("i")) add(`${stem.slice(0, -1)}y`, form);
  };
  strip("ed", "past");
  strip("ing", "ing");
  strip("er", "er");
  strip("est", "est");
  if (word.endsWith("s") && !word.endsWith("ss")) {
    if (word.endsWith("ies")) add(`${word.slice(0, -3)}y`, "s");
    if (word.endsWith("es")) add(word.slice(0, -2), "s");
    add(word.slice(0, -1), "s");
  }
  return forms;
}

/** Puts a base word into the form of the word it would replace. */
export function inflect(phrase: string, form: Form): string {
  if (form === "base") return phrase;
  const at = form === "s" && phrase.includes(" ") ? -1 : phrase.indexOf(" ");
  const word = at < 0 ? phrase : phrase.slice(0, at);
  const rest = at < 0 ? "" : phrase.slice(at);
  const verb = IRREGULAR.find(([base]) => base === word);
  if (form === "past" && verb) return verb[1] + rest;
  if (form === "participle" && verb) return verb[2] + rest;
  const consonantY = /[^aeiou]y$/.test(word);
  if (form === "s") {
    if (consonantY) return `${word.slice(0, -1)}ies${rest}`;
    return `${word}${/(s|x|z|ch|sh)$/.test(word) ? "es" : "s"}${rest}`;
  }
  if (form === "er" || form === "est") {
    const letters = word
      .replace(/[^aeiouy]+/g, " ")
      .trim()
      .split(" ").length;
    if (letters > 2 || (letters === 2 && !word.endsWith("y"))) {
      return `${form === "er" ? "more" : "most"} ${phrase}`;
    }
  }
  const ending = form === "past" || form === "participle" ? "ed" : form;
  if (consonantY && ending !== "ing") return `${word.slice(0, -1)}i${ending}${rest}`;
  if (word.endsWith("ie") && ending === "ing") return `${word.slice(0, -2)}ying${rest}`;
  if (word.endsWith("e") && !(ending === "ing" && /(ee|oe|ye)$/.test(word)))
    return `${word.slice(0, -1)}${ending}${rest}`;
  const double = /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(word) || /^qu[aeiou][^aeiouwxy]$/.test(word);
  return `${word}${double ? word.at(-1) : ""}${ending}${rest}`;
}

function caseLike(sample: string): (word: string) => string {
  if (sample.length > 1 && sample === sample.toUpperCase()) return (word) => word.toUpperCase();
  if (/^\p{Lu}/u.test(sample)) return (word) => word[0]!.toUpperCase() + word.slice(1);
  return (word) => word;
}

let loading: Promise<Thesaurus> | null = null;

/** Carried inside the app, and read the first time it is asked for. */
export function loadThesaurus(): Promise<Thesaurus> {
  loading ??= import("./words.txt?raw")
    .then((file) => readThesaurus(file.default))
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}
