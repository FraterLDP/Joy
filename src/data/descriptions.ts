import { findMentions, type MentionEntry } from "./mentions";
import { passageAt, sentenceAt, type Passage } from "./passages";

/**
 * What the prose says a character looks like, read by plain rules. It would rather miss a
 * description than report a wrong one: a sentence with two characters, or with both "his" and
 * "her", says nothing.
 */
export type Trait = "eyes" | "hair" | "hand";

export interface Claim {
  entryId: string;
  trait: Trait;
  /** The words as written: "green", "blue-grey". */
  said: string;
  /** The same as plain colors, so that grey and silver hair agree. */
  values: string[];
  passage: Passage;
}

const EYES: Record<string, string> = {
  blue: "blue",
  green: "green",
  brown: "brown",
  hazel: "hazel",
  grey: "grey",
  gray: "grey",
  black: "black",
  amber: "amber",
  violet: "violet",
};

const HAIR: Record<string, string> = {
  black: "black",
  brown: "brown",
  chestnut: "brown",
  brunette: "brown",
  blond: "blond",
  blonde: "blond",
  golden: "blond",
  red: "red",
  ginger: "red",
  auburn: "red",
  copper: "red",
  grey: "grey",
  gray: "grey",
  silver: "grey",
  white: "grey",
};

/** Colors near enough that a careful writer may use both. */
const NEAR = [
  ["hazel", "brown"],
  ["hazel", "green"],
  ["amber", "brown"],
  ["amber", "hazel"],
  ["grey", "blue"],
  ["black", "brown"],
];

const color = (list: Record<string, string>) => {
  const one = Object.keys(list).join("|");
  return `(?:${one})(?:[- ](?:and[- ])?(?:${one}))?`;
};
const BEFORE = "(?:(?!and |or )[a-z-]+,? ){0,2}";
const AFTER = "(?:(?:a|the|very|so|still|deep|pale|dark|light|bright|clear|soft|dull) ){0,3}";
/** Whose eyes: a pronoun, or one or more words that must turn out to be the character's name. */
const OWNER = "(his|her|their|[\\p{L}'’-]+['’]s|(?:she|he|they|[\\p{L}'’-]+) (?:had|has|have))";

interface Pattern {
  trait: Trait;
  list: Record<string, string>;
  find: RegExp;
}

const PATTERNS: Pattern[] = [
  ["eyes", EYES, `${BEFORE}(${color(EYES)}) eyes`],
  ["eyes", EYES, `${BEFORE}eyes (?:were|are) ${AFTER}(${color(EYES)})`],
  ["hair", HAIR, `${BEFORE}(${color(HAIR)}) (?:hair|curls|braids?)`],
  ["hair", HAIR, `${BEFORE}hair (?:was|is) ${AFTER}(${color(HAIR)})`],
].map(([trait, list, rest]) => ({
  trait: trait as Trait,
  list: list as Record<string, string>,
  find: new RegExp(`(?<![\\p{L}\\p{N}])${OWNER} ${rest as string}(?![\\p{L}-])`, "giu"),
}));
PATTERNS.push({
  trait: "hand",
  list: {},
  find: /(?<![\p{L}\p{N}])(she|he|they|[\p{L}'’-]+) (?:was|were|is|are) (left|right)-handed\b/giu,
});

/** In World the entry is about one character, so the words need no owner. */
const LOOSE: Pattern[] = [
  { trait: "eyes", list: EYES, find: new RegExp(`\\b()(${color(EYES)}) eyes\\b`, "giu") },
  {
    trait: "eyes",
    list: EYES,
    find: new RegExp(`\\b()eyes:? (?:were |are )?(${color(EYES)})\\b`, "giu"),
  },
  {
    trait: "hair",
    list: HAIR,
    find: new RegExp(`\\b()(${color(HAIR)}) (?:hair|curls|braids?)\\b`, "giu"),
  },
  {
    trait: "hair",
    list: HAIR,
    find: new RegExp(`\\b()hair:? (?:was |is )?(${color(HAIR)})\\b`, "giu"),
  },
  { trait: "hand", list: {}, find: /\b()(left|right)-handed\b/giu },
];

/** Sentences that say what was not so, or was changed on purpose. */
const UNSURE =
  /\b(?:not|never|no longer|used to|once|if|like|dyed?|wigs?|lens(?:es)?|painted|disguised?|pretend\w*)\b|n['’]t\b/iu;

/** Somebody else is in the sentence, so "her eyes" may be theirs. */
const OTHERS =
  /\b(?:mother|father|sister|brother|son|daughter|wife|husband|friend|twin|aunt|uncle|cousin|horse|dog|cat|man|woman|boy|girl|child|baby|stranger|someone|somebody|another|guard|soldier|nurse|doctor|king|queen|captain|mam|mum|mom|dad|grand\w+)\b/iu;

function valuesOf(said: string, list: Record<string, string>): string[] {
  const words = said.toLowerCase().split(/[^a-z]+/);
  const found = words.map((word) => list[word]).filter((value): value is string => Boolean(value));
  return found.length ? [...new Set(found)] : [said.toLowerCase()];
}

export function readClaims(sceneId: string, body: string, everyone: Person[]): Claim[] {
  if (!/\beyes\b|\bhair\b|\bcurls\b|\bbraids?\b|-handed\b/iu.test(body)) return [];
  const people = new Set(everyone.filter((entry) => entry.person).map((entry) => entry.id));
  const claims: Claim[] = [];
  for (const { trait, list, find } of PATTERNS) {
    for (const match of body.matchAll(find)) {
      const start = match.index;
      const end = start + match[0].length;
      const { from, to } = sentenceAt(body, start, end);
      const sentence = body.slice(from, to);
      if (UNSURE.test(sentence) || OTHERS.test(sentence)) continue;
      if (/\b(?:his|he|him)\b/iu.test(sentence) && /\b(?:her|she|hers)\b/iu.test(sentence))
        continue;
      const named = findMentions(sentence.replace(/['’]s\b/gu, "  "), everyone);
      const hits = named.filter((hit) => people.has(hit.entryId));
      const [entryId, more] = [...new Set(hits.map((hit) => hit.entryId))];
      if (!entryId || more || strangers(sentence, named)) continue;
      const owner = match[1]!.replace(/['’]s$| (?:had|has|have)$/iu, "").toLowerCase();
      if (
        !/^(?:his|her|their|she|he|they)$/.test(owner) &&
        !hits.some((hit) => hit.text.toLowerCase().split(/\s+/).at(-1) === owner)
      )
        continue;
      claims.push({
        entryId,
        trait,
        said: match[2]!.toLowerCase(),
        values: valuesOf(match[2]!, list),
        passage: passageAt(sceneId, body, start, end),
      });
    }
  }
  return claims;
}

export interface Person extends MentionEntry {
  person: boolean;
}

/** A capital in mid-sentence that is no part of the character's name: probably someone else. */
function strangers(sentence: string, hits: { start: number; end: number }[]): boolean {
  for (const word of sentence.matchAll(/(?<=[\p{Ll},;] )\p{Lu}[\p{L}'’]+/gu)) {
    const at = word.index;
    if (!/^I['’]/.test(word[0]) && !hits.some((hit) => at >= hit.start && at < hit.end))
      return true;
  }
  return false;
}

/** What World says about one character: in a field named for it, or in any text there. */
export function worldClaims(
  entryId: string,
  fields: { key: string; value: string }[],
  body: string,
): Claim[] {
  const claims: Claim[] = [];
  const texts = [...fields.map((field) => ({ ...field })), { key: "", value: body }];
  for (const { key, value } of texts) {
    const about = /\beyes?\b/i.test(key) ? "eyes " : /\bhair\b/i.test(key) ? "hair " : "";
    const text = about + value;
    for (const { trait, list, find } of LOOSE) {
      for (const match of text.matchAll(find)) {
        const { from, to } = sentenceAt(text, match.index, match.index + match[0].length);
        const sentence = text.slice(from, to).trim();
        if (UNSURE.test(sentence) || OTHERS.test(sentence)) continue;
        claims.push({
          entryId,
          trait,
          said: match[2]!.toLowerCase(),
          values: valuesOf(match[2]!, list),
          passage: { sceneId: "", text: about ? `${key}: ${value}` : sentence, find: "" },
        });
      }
    }
  }
  return claims;
}

export function disagree(first: Claim, later: Claim): boolean {
  // Hair goes grey. That is not a mistake.
  if (first.trait === "hair" && later.values.includes("grey")) return false;
  return !first.values.some((a) =>
    later.values.some((b) => a === b || NEAR.some((pair) => pair.includes(a) && pair.includes(b))),
  );
}
