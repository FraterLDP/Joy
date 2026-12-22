import { splitScenes } from "./sceneBreaks";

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
one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand
hope god michaelmas christmas easter illustration copyright ladyship gutenberg heaven
`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Titles and common nouns that only name someone when a name follows them
 * ("Lady Maeve"). On their own they are not suggested.
 */
const TITLES = new Set(
  "sir lady lord king queen prince princess duke duchess god goddess gods mother father brother sister aunt uncle captain colonel major general lieutenant master mistress mister miss mr mrs ms dr doctor saint father's mother's ladyship".split(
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
  kind: "name" | "dialogue" | "alias" | "place";
  sample: string;
  existingId?: string;
  /** A shorter form folded into this name, such as "Sreng" for "Sreng mac Del". */
  aliases?: string[];
}

/** "You're" and "Couldn't" are never names, whoever they stand for. */
const CONTRACTION = /['’](?:re|ll|ve|d|m)$|n['’]t$/iu;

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
  for (const match of text.matchAll(
    /\b[A-Z][\p{L}'’]+(?:\s+(?:(?:mac|ap|van|von|de|di|bin|of)\s+)?[A-Z][\p{L}'’]+){0,3}\b/gu,
  )) {
    const words = match[0].split(/\s+/);
    let index = match.index ?? 0;
    // "Then Maeve" is Maeve; drop the sentence starter in front of a name.
    while (words.length > 1 && notAName(words[0] ?? "")) {
      index = text.indexOf(words[1] ?? "", index + (words[0]?.length ?? 0));
      words.shift();
    }
    const name = stripNamePossessive(words.join(" "));
    if (name.length < 2) continue;
    if (words.length === 1 && (notAName(name) || TITLES.has(fold(name)))) continue;
    if (words.length > 1 && TITLES.has(fold((words[0] ?? "").replace(/\.$/u, "")))) continue;
    const before = text.slice(Math.max(0, index - 16), index);
    if (
      /\b(Mr|Mrs|Ms|Miss|Dr|Doctor|Captain|Colonel|Major|General|Lieutenant|Lord|Lady|Sir|Master|Mistress|Saint|King|Queen|Prince|Princess|Duke|Duchess)\.?\s+$/u.test(
        before,
      )
    ) {
      continue;
    }
    add(name, "name", sentenceAt(text, index));
    if (opensSentence(text, index)) {
      starts.set(name.toLowerCase(), (starts.get(name.toLowerCase()) ?? 0) + 1);
    }
  }
  for (const match of text.matchAll(
    /\b([A-Z][\p{L}'’]+)\s+(?:said|asked|whispered|called|cried|muttered|replied|answered)\b/gu,
  )) {
    const name = stripNamePossessive(match[1] ?? "");
    if (name && !notAName(name) && !TITLES.has(fold(name))) {
      add(name, "dialogue", sentenceAt(text, match.index ?? 0));
    }
  }
  for (const match of text.matchAll(
    /\b(?:said|asked|whispered|called|cried|muttered|replied|answered)\s+([A-Z][\p{L}'’]+)\b/gu,
  )) {
    const name = stripNamePossessive(match[1] ?? "");
    if (name && !notAName(name) && !TITLES.has(fold(name))) {
      add(name, "dialogue", sentenceAt(text, match.index ?? 0));
    }
  }
  for (const match of text.matchAll(
    /\b(Mr|Mrs|Ms|Miss|Dr|Doctor|Captain|Colonel|Major|General|Lieutenant|Lord|Lady|Sir|Master|Mistress|Saint|King|Queen|Prince|Princess|Duke|Duchess)\.?\s+([A-Z][\p{L}'’]+(?:\s+[A-Z][\p{L}'’]+)?)/gu,
  )) {
    const title = match[1] ?? "";
    const rest = stripNamePossessive(match[2] ?? "");
    if (!rest || TITLES.has(fold(rest))) continue;
    const dotted = /^(Mr|Mrs|Ms|Dr)$/u.test(title);
    const name = dotted ? `${title}. ${rest}` : `${title} ${rest}`;
    add(name, "name", sentenceAt(text, match.index ?? 0));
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
  return mergeShortForms(
    candidates.filter((candidate) => !mostlyStartsSentences(candidate, starts, text)),
  ).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function notAName(word: string): boolean {
  return COMMON.has(fold(word)) || CONTRACTION.test(word);
}

// The positional rule needs a second reason to doubt a word: it is a known English
// starter, or the text also writes it in lower case ("Rope" and "the rope").
// Repeated unfamiliar words can be names even when they always open a sentence.
const AMBIGUOUS_STARTERS = new Set(["will", "may", "june", "august", "somewhere", "rain"]);

function mostlyStartsSentences(
  candidate: Candidate,
  starts: Map<string, number>,
  text: string,
): boolean {
  if (candidate.kind !== "name" || candidate.name.includes(" ")) return false;
  const lower = candidate.name.toLowerCase();
  if (!AMBIGUOUS_STARTERS.has(fold(candidate.name)) && !namePattern(lower).test(text)) {
    return false;
  }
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

/** The sentence around an index, trimmed for the review list. */
function sentenceAt(text: string, index: number): string {
  const prior = Math.max(
    text.lastIndexOf(".", index - 1),
    text.lastIndexOf("!", index - 1),
    text.lastIndexOf("?", index - 1),
    text.lastIndexOf("\n", index - 1),
  );
  const begin = prior < 0 ? 0 : prior + 1;
  let end = text.length;
  for (const mark of [".", "!", "?", "\n"]) {
    const at = text.indexOf(mark, index);
    if (at >= 0 && at < end) end = mark === "\n" ? at : at + 1;
  }
  const sentence = text.slice(begin, end).replace(/\s+/g, " ").trim();
  return sentence.length > 180 ? `${sentence.slice(0, 179).replace(/\s+\S*$/u, "")}…` : sentence;
}

/**
 * Fold "Sreng" into "Sreng mac Del" when the short form is not already its own
 * canon entry. Two longer names that share a surname ("Mr. Bennet", "Mrs. Bennet")
 * keep the bare surname out only when it never stands alone.
 */
function mergeShortForms(candidates: Candidate[]): Candidate[] {
  const drop = new Set<string>();
  const longs = candidates.filter((candidate) => candidate.name.includes(" "));
  for (const short of candidates) {
    if (short.name.includes(" ") || short.existingId) continue;
    const hosts = longs.filter((long) => {
      const parts = long.name.split(/\s+/);
      const first = (parts[0] ?? "").replace(/\.$/u, "");
      const last = parts[parts.length - 1] ?? "";
      return fold(first) === fold(short.name) || fold(last) === fold(short.name);
    });
    if (hosts.length !== 1) continue;
    const host = hosts[0];
    if (!host) continue;
    host.count += short.count;
    host.aliases = [...new Set([...(host.aliases ?? []), short.name])];
    if (short.kind === "dialogue") host.kind = host.kind === "alias" ? "alias" : "dialogue";
    drop.add(fold(short.name));
  }
  return candidates.filter((candidate) => !drop.has(fold(candidate.name)));
}

const LAND = new Set(
  "river ridge keep forest creek mountain mount lake bay sea island valley hill wood woods castle harbor harbour glen ford bridge falls peak pass marsh desert coast shore moor heath vale hall tower gate park manor abbey quay quays pier wharf dock docks cove cape isle strand cliffs fort road tavern temple cathedral house parsonage lodge inn street square village town county".split(
    " ",
  ),
);

/** Real places a rules pass can recognize without a network call. Fiction names come from the text. */
const MONTHS = new Set(
  "january february march april may june july august september october november december".split(
    " ",
  ),
);

const GAZETTEER = new Set(
  "london paris rome york dublin edinburgh athens cairo venice florence oxford cambridge boston england france ireland scotland italy spain greece egypt india china japan africa america europe asia thames nile alps mediterranean".split(
    " ",
  ),
);

const PREPOSITION =
  /\b(?:in|at|to|from|toward|towards|near)\s+([A-Z][\p{L}'’]+(?:\s+[A-Z][\p{L}'’]+){0,2})/gu;

export interface SceneCast {
  chapterTitle: string;
  sceneTitle: string;
  characters: string[];
}

export interface Appearance {
  name: string;
  first: string;
  last: string;
  count: number;
}

export interface SuggestedLink {
  left: string;
  right: string;
  count: number;
  sample: string;
}

export function mergeSuggestedLinks(
  current: SuggestedLink[],
  incoming: SuggestedLink[],
): SuggestedLink[] {
  const out = current.map((link) => ({ ...link }));
  for (const link of incoming) {
    const index = out.findIndex(
      (item) => fold(item.left) === fold(link.left) && fold(item.right) === fold(link.right),
    );
    if (index < 0) out.push({ ...link });
    else {
      const kept = out[index];
      if (kept) out[index] = { ...kept, count: Math.max(kept.count, link.count) };
    }
  }
  return out.sort((a, b) => b.count - a.count || a.left.localeCompare(b.left));
}

export interface ManuscriptChapter {
  title: string;
  body: string;
}

export interface ManuscriptReading {
  characters: Candidate[];
  places: Candidate[];
  scenes: SceneCast[];
  appearances: Appearance[];
  links: SuggestedLink[];
}

function worthPlace(name: string): boolean {
  const words = name.split(/\s+/);
  if (words.some((word) => TITLES.has(fold(word.replace(/\.$/u, ""))) || fold(word) === "mr")) {
    return false;
  }
  if (words.length === 1 && (notAName(name) || TITLES.has(fold(name)))) return false;
  return true;
}

/** Places only: prepositions, land words, and a small gazetteer. No plot summary. */
export function extractPlaces(text: string): Candidate[] {
  const seeds = new Map<string, string>();
  const seed = (name: string) => {
    const clean = stripNamePossessive(name).replace(/\s+/g, " ").trim();
    const bare = clean.replace(/^(?:The|A|An)\s+/u, "");
    if (!worthPlace(bare) || MONTHS.has(fold(bare))) return;
    if (bare.length < 4 && !GAZETTEER.has(fold(bare))) return;
    const key = fold(bare);
    if (!seeds.has(key)) seeds.set(key, bare);
  };
  PREPOSITION.lastIndex = 0;
  for (const match of text.matchAll(PREPOSITION)) seed(match[1] ?? "");
  for (const match of text.matchAll(/\b([A-Z][\p{L}'’]+(?:\s+[A-Z][\p{L}'’]+){1,2})\b/gu)) {
    const name = match[1] ?? "";
    if (!name.split(/\s+/).some((word) => LAND.has(fold(word)))) continue;
    seed(name);
  }
  for (const match of text.matchAll(/\b([A-Z][\p{L}'’]+)\b/gu)) {
    if (!GAZETTEER.has(fold(match[1] ?? ""))) continue;
    seed(match[1] ?? "");
  }
  const found: Candidate[] = [];
  for (const [, name] of seeds) {
    const full = [...text.matchAll(new RegExp(namePattern(name).source, "gu"))];
    const words = name.split(/\s+/);
    const tail = words[words.length - 1] ?? "";
    const head = words.length >= 2 && LAND.has(fold(tail)) ? words.slice(0, -1).join(" ") : "";
    const extra =
      head && !COMMON.has(fold(head))
        ? [
            ...text.matchAll(
              new RegExp(
                `${namePattern(head).source}(?!\\s+${tail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
                "gu",
              ),
            ),
          ]
        : [];
    const count = full.length + extra.length;
    if (count < 2) continue;
    const at = full[0]?.index ?? extra[0]?.index ?? 0;
    found.push({ name, count, kind: "place", sample: sentenceAt(text, at) });
  }
  return collapsePlaces(mergeShortForms(found));
}

/** One card for Netherfield, Netherfield Park, and Netherfield House. */
function collapsePlaces(places: Candidate[]): Candidate[] {
  const groups = new Map<string, Candidate[]>();
  for (const place of places) {
    const head =
      place.name
        .split(/\s+/)
        .find((word) => !LAND.has(fold(word)) && !TITLES.has(fold(word.replace(/\.$/u, "")))) ??
      place.name;
    const list = groups.get(fold(head)) ?? [];
    list.push(place);
    groups.set(fold(head), list);
  }
  const out: Candidate[] = [];
  for (const list of groups.values()) {
    list.sort(
      (a, b) =>
        b.count - a.count ||
        Number(/\bPark\b/u.test(b.name)) - Number(/\bPark\b/u.test(a.name)) ||
        b.name.length - a.name.length,
    );
    const keeper = { ...list[0]! };
    keeper.count = Math.max(...list.map((place) => place.count));
    keeper.aliases = [
      ...new Set([
        ...(keeper.aliases ?? []),
        ...list.slice(1).flatMap((place) => [place.name, ...(place.aliases ?? [])]),
      ]),
    ].filter((alias) => fold(alias) !== fold(keeper.name));
    out.push(keeper);
  }
  return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function namePattern(name: string): RegExp {
  const body = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "u");
}

function mentions(text: string, name: string): boolean {
  return namePattern(name).test(text);
}

function stopped(name: string, dismissed: string[]): boolean {
  const set = new Set(dismissed.map((item) => fold(item)));
  return set.has(fold(name)) || notAName(name);
}

/** Characters, places, who shares a scene, and who appears together. Nothing is written. */
export function readManuscript(
  chapters: ManuscriptChapter[],
  existing: KnownName[] = [],
  dismissed: string[] = [],
): ManuscriptReading {
  const body = chapters.filter(
    (chapter) => chapter.title !== "Front matter" && chapter.body.trim(),
  );
  const cleaned = body.map((chapter) => ({
    title: chapter.title,
    body: chapter.body
      .split(/\n/)
      .filter(
        (line) =>
          !/^\s*\[(?:Illustration|Copyright|_Copyright)/i.test(line) &&
          !/project gutenberg/i.test(line),
      )
      .join("\n"),
  }));
  const text = cleaned.map((chapter) => chapter.body).join("\n\n");
  const titled = (name: string) =>
    name.split(/\s+/).some((word) => TITLES.has(fold(word.replace(/\.$/u, ""))));
  const landName = (name: string) => name.split(/\s+/).some((word) => LAND.has(fold(word)));
  let characters = extractCandidates(text, existing).filter(
    (candidate) => !stopped(candidate.name, dismissed),
  );
  characters = characters.filter(
    (candidate) =>
      candidate.kind === "dialogue" || titled(candidate.name) || !landName(candidate.name),
  );
  let places = extractPlaces(text).filter((place) => !stopped(place.name, dismissed));
  const samePerson = (placeName: string) =>
    characters.find(
      (candidate) =>
        fold(candidate.name) === fold(placeName) ||
        (candidate.aliases ?? []).some((alias) => fold(alias) === fold(placeName)),
    );
  places = places.filter((place) => {
    const person = samePerson(place.name);
    if (
      person &&
      !landName(place.name) &&
      !GAZETTEER.has(fold(place.name)) &&
      (person.kind === "dialogue" || titled(person.name) || person.count > place.count * 2)
    ) {
      return false;
    }
    const words = place.name
      .split(/\s+/)
      .map((word) => fold(word.replace(/\.$/u, "")))
      .filter((word) => !LAND.has(word) && !TITLES.has(word));
    const people = new Set(
      characters.flatMap((candidate) => [
        fold(candidate.name),
        ...(candidate.aliases ?? []).map(fold),
        ...candidate.name.split(/\s+/).map((word) => fold(word.replace(/\.$/u, ""))),
      ]),
    );
    if (words.length > 1 && words.every((word) => people.has(word))) return false;
    const surname = fold(place.name.split(/\s+/).at(-1) ?? "");
    const titledSurname = characters.some((candidate) => {
      if (!titled(candidate.name)) return false;
      const last = fold(candidate.name.split(/\s+/).at(-1) ?? "");
      return last === surname && surname.length > 3;
    });
    if (titledSurname && !landName(place.name) && !GAZETTEER.has(fold(place.name))) return false;
    return true;
  });
  const placeNames = new Set(
    places.flatMap((place) => [fold(place.name), ...(place.aliases ?? []).map(fold)]),
  );
  characters = characters.filter(
    (candidate) =>
      candidate.kind === "dialogue" ||
      titled(candidate.name) ||
      !placeNames.has(fold(candidate.name)),
  );
  const scenes: SceneCast[] = [];
  for (const chapter of cleaned) {
    const parts = splitScenes(chapter.body);
    parts.forEach((part, index) => {
      const present = characters
        .filter(
          (candidate) =>
            mentions(part, candidate.name) ||
            (candidate.aliases ?? []).some((alias) => mentions(part, alias)),
        )
        .map((candidate) => candidate.name);
      scenes.push({
        chapterTitle: chapter.title,
        sceneTitle: parts.length > 1 ? `${chapter.title} · ${index + 1}` : chapter.title,
        characters: present,
      });
    });
  }
  const appearances: Appearance[] = characters.map((candidate) => {
    const seen = cleaned.filter(
      (chapter) =>
        mentions(chapter.body, candidate.name) ||
        (candidate.aliases ?? []).some((alias) => mentions(chapter.body, alias)),
    );
    return {
      name: candidate.name,
      first: seen[0]?.title ?? "",
      last: seen[seen.length - 1]?.title ?? "",
      count: candidate.count,
    };
  });
  const pairs = new Map<string, SuggestedLink>();
  for (const scene of scenes) {
    const names = [...scene.characters].sort((a, b) => a.localeCompare(b));
    for (let i = 0; i < names.length; i += 1) {
      for (let j = i + 1; j < names.length; j += 1) {
        const left = names[i] ?? "";
        const right = names[j] ?? "";
        const key = `${fold(left)}\0${fold(right)}`;
        const current = pairs.get(key);
        if (current) current.count += 1;
        else pairs.set(key, { left, right, count: 1, sample: scene.sceneTitle });
      }
    }
  }
  return {
    characters,
    places,
    scenes,
    appearances,
    links: [...pairs.values()]
      .filter((link) => link.count >= 2)
      .sort((a, b) => b.count - a.count || a.left.localeCompare(b.left))
      .slice(0, 40),
  };
}

export interface NewName {
  name: string;
  entryType: "character" | "place";
}

/** Names the text keeps using that have no card yet, as people or places. */
export function repeatedNewNames(
  text: string,
  known: KnownName[],
  dismissed: string[] = [],
  minimum = 3,
): NewName[] {
  const taken = new Set(
    known.flatMap((entry) =>
      [entry.name, ...entry.aliases].flatMap((name) => [fold(name), ...fold(name).split(/\s+/)]),
    ),
  );
  const reading = readManuscript([{ title: "", body: text }], known, dismissed);
  const count = (name: string) =>
    [...text.matchAll(new RegExp(namePattern(name).source, "gu"))].length;
  // "Maeve Doyle" once and "Maeve" five times is one person who keeps returning.
  const pick = (list: Candidate[], entryType: NewName["entryType"]) =>
    list
      .filter((item) => !item.existingId && !taken.has(fold(item.name)))
      .map((item) => ({
        name: item.name,
        entryType,
        uses: Math.max(...[item.name, ...(item.aliases ?? [])].map(count)),
      }));
  return [...pick(reading.characters, "character"), ...pick(reading.places, "place")]
    .filter((item) => item.uses >= minimum)
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
    .map(({ name, entryType }) => ({ name, entryType }));
}
