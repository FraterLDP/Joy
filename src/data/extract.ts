/**
 * Common English words that are capitalized only because they start a sentence
 * or a line of dialogue. Compared lower case, with ’ folded to '. Words that are
 * also given names (Will, May, June, August) are left out; the sentence-start rule
 * below catches them when they are not names.
 */
const COMMON = new Set(
  `
a about above across after afterward again against ah ahead all almost alone along already also although always am among an and another any anybody anyone anything anyway anywhere are around as at away
back be because been before behind being below beneath beside besides best better between beyond both but by
can cannot could couldn't
day dear did didn't do does doesn't doing don't done down during
each either else enough even ever every everybody everyone everything everywhere except
far few finally first for from further
good goodbye got
had hadn't half has hasn't have haven't having he he'd he'll he's hello her here here's hers herself hey him himself his how however
i i'd i'll i'm i've if in indeed inside instead into is isn't it it'd it'll it's its itself
just
last later least less let let's like little long
many maybe me meanwhile might more most much must my myself
near nearly neither never next no nobody none nor not nothing now nowhere
of off oh often okay ok on once one only onto or other others otherwise our ours ourselves out outside over own
perhaps please
quite
rather really right
same several shall she she'd she'll she's should shouldn't since so some somebody someone something sometimes somewhere soon still such sure
than thank thanks that that's the their theirs them themselves then there there's therefore these they they'd they'll they're they've thing things this those though through throughout thus till to today together tomorrow tonight too toward towards
under unless until up upon us
very
was wasn't we we'd we'll we're we've well were weren't what what's whatever when whenever where wherever whether which while who  who's whoever whole whom whose why with within without won't would wouldn't
yeah yes yesterday yet you you'd you'll you're you've your yours yourself yourselves
monday tuesday wednesday thursday friday saturday sunday
january february july september october november december
`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Titles and common nouns that only name someone when a name follows them
 * ("Lady Maeve"). On their own they are not suggested.
 */
const TITLES = new Set(
  "sir lady lord king queen prince princess duke duchess god goddess gods mother father brother sister aunt uncle captain master mistress mister miss mr mrs ms dr doctor saint father's mother's".split(
    " ",
  ),
);

export interface KnownName {
  id: string;
  name: string;
  aliases: string[];
}

export interface Candidate {
  name: string;
  count: number;
  kind: "name" | "dialogue" | "alias";
  sample: string;
  existingId?: string;
}

const fold = (word: string) => word.toLowerCase().replace(/’/g, "'");

export function stripNamePossessive(name: string): string {
  return name.replace(/['’]s$/iu, "");
}

export function extractCandidates(text: string, existing: KnownName[] = []): Candidate[] {
  const counts = new Map<string, Candidate>();
  /** How often each name opened a sentence, to tell names from sentence starters. */
  const starts = new Map<string, number>();
  const add = (name: string, kind: Candidate["kind"], sample: string) => {
    const key = name.toLowerCase();
    const current = counts.get(key);
    if (current) {
      current.count += 1;
      if (kind === "dialogue") current.kind = "dialogue";
      return;
    }
    counts.set(key, { name, count: 1, kind, sample });
  };
  for (const match of text.matchAll(/\b[A-Z][\p{L}'’]+(?:\s+[A-Z][\p{L}'’]+){0,2}\b/gu)) {
    const words = match[0].split(/\s+/);
    let index = match.index ?? 0;
    // "Then Maeve" is Maeve; drop the sentence starter in front of a name.
    while (words.length > 1 && COMMON.has(fold(words[0] ?? ""))) {
      index = text.indexOf(words[1] ?? "", index + (words[0]?.length ?? 0));
      words.shift();
    }
    const name = stripNamePossessive(words.join(" "));
    if (name.length < 2) continue;
    if (words.length === 1 && (COMMON.has(fold(name)) || TITLES.has(fold(name)))) continue;
    const start = Math.max(0, index - 20);
    add(name, "name", text.slice(start, start + name.length + 40).trim());
    if (opensSentence(text, index)) {
      starts.set(name.toLowerCase(), (starts.get(name.toLowerCase()) ?? 0) + 1);
    }
  }
  for (const match of text.matchAll(
    /\b([A-Z][\p{L}'’]+)\s+(?:said|asked|whispered|called|cried|muttered)\b/gu,
  )) {
    const name = stripNamePossessive(match[1] ?? "");
    if (name && !COMMON.has(fold(name)) && !TITLES.has(fold(name))) {
      add(name, "dialogue", match[0]);
    }
  }
  const candidates = [...counts.values()].filter(
    (candidate) => candidate.count >= 2 || candidate.kind === "dialogue",
  );
  for (const candidate of candidates) {
    const known = existing.find((entry) =>
      [entry.name, ...entry.aliases].some(
        (name) => fold(stripNamePossessive(name)) === fold(candidate.name),
      ),
    );
    if (known) {
      candidate.kind = "alias";
      candidate.existingId = known.id;
    }
  }
  return candidates
    .filter((candidate) => !mostlyStartsSentences(candidate, starts))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// Only known English starters use the positional rule. Repeated unfamiliar
// words can be names even when they always open a sentence.
const AMBIGUOUS_STARTERS = new Set(["will", "may", "june", "august", "somewhere", "rain"]);

function mostlyStartsSentences(candidate: Candidate, starts: Map<string, number>): boolean {
  if (candidate.kind !== "name" || !AMBIGUOUS_STARTERS.has(fold(candidate.name))) return false;
  const opened = starts.get(candidate.name.toLowerCase()) ?? 0;
  return opened / candidate.count > 0.5;
}

/** True when the word at index opens a sentence, a line or a quotation. */
function opensSentence(text: string, index: number): boolean {
  let at = index - 1;
  while (at >= 0 && /[\s"“‘'(—–-]/u.test(text.charAt(at))) {
    if (text.charAt(at) === "\n") return true;
    at -= 1;
  }
  if (at < 0) return true;
  return /[.!?…:;]/u.test(text.charAt(at));
}
