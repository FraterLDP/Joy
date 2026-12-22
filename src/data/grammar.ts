/** What Joy keeps from a grammar engine: offsets into the checked paragraph, and the fixes. */
export interface GrammarIssue {
  from: number;
  to: number;
  rule: string;
  reason: string;
  replacements: string[];
}

/** One finding as the engine reports it. */
export interface RawLint {
  rule: string;
  kind: string;
  start: number;
  end: number;
  message: string;
  replacements: string[];
}

/** Matters of taste, or work the spelling and spacing checks already do. */
const STYLE_KINDS = new Set([
  "Enhancement",
  "Formatting",
  "Readability",
  "Redundancy",
  "Regionalism",
  "Repetition",
  "Style",
]);

/** Rules that are wrong too often in fiction. Joy has its own version of a few of them. */
export const NOISY_RULES = [
  "ABitOfPlural",
  "AsEvidentBy",
  "AvoidCurses",
  "Bollocks",
  "CommaFixes",
  "CompoundNouns",
  "Damages",
  "Dashes",
  "DiscourseMarkers",
  "DisjointPrefixes",
  "EllipsisLength",
  "Everyone",
  "Excellent",
  "ExceptOf",
  "FillerWords",
  "FindOut",
  "ForAWhile",
  "Freezing",
  "Gonna",
  "Gotta",
  "Hedging",
  "InterestedIn",
  "ItTimeAuxiliary",
  "LongSentences",
  "MassNouns",
  "MergeWords",
  "MissingPreposition",
  "MissingTo",
  "NoFrenchSpaces",
  "OneOfTheSingular",
  "OrthographicConsistency",
  "Overall",
  "OxfordComma",
  "PronounContraction",
  "ProperNouns",
  "QuiteQuiet",
  "QuoteSpacing",
  "RedundantFirsts",
  "RedundantThat",
  "RepeatedWords",
  "SentenceCapitalization",
  "SingleBe",
  "Someone",
  "SoonToBe",
  "Spaces",
  "SpellCheck",
  "SplitWords",
  "The",
  "TheirToTheyre",
  "TheyToThem",
  "ThisTypeOfThing",
  "UnclosedQuotes",
  "UseEllipsisCharacter",
  "UseToUsedTo",
  "Wanna",
  "WayTooAdjective",
  "WhomSubjectOfVerb",
  "WrongNegative",
];
const NOISY = new Set(NOISY_RULES);

/** People do not speak by the book. Inside quotation marks these are left alone. */
const NARRATION_KINDS = new Set(["Agreement", "Grammar", "Nonstandard", "Usage"]);
/** Slips of the keyboard, not of the speaker, whatever their kind. */
const ALWAYS = new Set(["ItsPossessive", "ItsContraction", "ThereToTheir"]);

/** Rules worth keeping only where the words around them agree. */
function fitsContext(rule: string, before: string, word: string, after: string): boolean {
  // “She last saw him” and “is he open” put another kind of word where a verb would stand.
  if (rule === "PronounVerbAgreement")
    return (
      // “She burst into tears” is the past, which looks the same as the plural.
      !/^(?:beat|bet|bid|burst|cast|cost|cut|fit|hit|hurt|knit|let|put|quit|read|rid|set|shed|shut|slit|spit|split|spread|thrust|upset|wed|wet)$/iu.test(
        word,
      ) &&
      !/^(?:last|first|next|open|once|just|even|still|only|alone)$/iu.test(word) &&
      !/\b(?:is|was|did|does|do|could|would|should|might|may|must|can|will|shall|let|had|has|have|see|saw|hear|heard|watch|watched|make|made|help|helped|lest|that)\s+\p{L}+\s+$/iu.test(
        before,
      )
    );
  // “The news of its being lost” is right.
  if (rule === "ItsContraction")
    return !/\b(?:about|by|despite|for|from|in|of|on|to|with|without)\s+$/iu.test(before);
  // “Too cross to write” is right. “Gave it too me” is not.
  if (rule === "ToTwoToo" && word.toLowerCase() === "too")
    return /^\s+(?:me|him|her|us|them|you|the|my|his|our|their)\b/iu.test(after);
  return true;
}

interface OwnRule {
  rule: string;
  /** The first group is the part to underline and replace. */
  pattern: RegExp;
  reason: string;
  fix: (word: string) => string[];
  /** Left alone inside quotation marks. */
  narrationOnly?: boolean;
  /** Skipped when the words before it match. */
  unlessAfter?: RegExp;
}

const same = (fixed: string) => (word: string) => [likeCase(word, fixed)];

const REPEATABLE =
  "the|a|an|of|to|and|in|is|it|was|he|she|with|for|on|at|his|they|but|as|be|my|we|were|from|by|or|are|their|this";

const PLURAL_OF: Record<string, string> = {
  is: "are",
  has: "have",
  does: "do",
  goes: "go",
  cries: "cry",
};
const SINGULAR_VERBS =
  "plays|runs|walks|sits|stands|looks|knows|wants|sees|comes|takes|makes|says|gets|waits|sleeps|eats|sings|laughs|cries|thinks|speaks|talks|lives|works|needs|keeps|leaves|turns|begins|seems|feels|hears|holds|brings|gathers|follows|remembers|believes";

const OWN_RULES: OwnRule[] = [
  {
    rule: "RepeatedWord",
    pattern: new RegExp(`(?<![\\p{L}'’-])((${REPEATABLE})[ \\t]+\\2)(?![\\p{L}'’-])`, "diu"),
    reason: "The same word twice",
    fix: (word) => [word.split(/\s+/u)[0] ?? word],
  },
  {
    rule: "YourToYoure",
    pattern:
      /(?<!\p{L})(your)(?=\s+(?:not\s+(?:\p{L}+)|gonna|going\s+to|(?:wrong|late|early|joking|kidding|lying)[.,!?;]))/diu,
    reason: "“Your” shows belonging. This looks like “you are”.",
    fix: same("you're"),
    unlessAfter: /\b(?:of|about|despite|than|for|with|by|on|to|from)\s+$/iu,
  },
  {
    rule: "YoureToYour",
    pattern:
      /(?<!\p{L})(you['’]re)(?=\s+(?!(?:with|at|in|on|not|all|what|who|after|from|for|of|to|by|up|out|here|there|that|this|it|is|near|under|over|so|sure|the|a|an)\s)(?!\p{L}+(?:ing|ed)\s)\p{L}+\s+(?:is|was|has|had)\s)/diu,
    reason: "“You’re” means “you are”. This looks like “your”.",
    fix: same("your"),
    unlessAfter: /\b(?:what|who|where|how|think|if|when|that|because|say|said)\s+$/iu,
  },
  {
    rule: "TheirToTheyre",
    pattern:
      /(?<!\p{L})(their)(?=\s+(?:gonna|(?:going|coming)\s+(?:to|home|back|away|out|with)\b|not\s+(?:here|there|going|coming|ready|home)\b))/diu,
    reason: "“Their” shows belonging. This looks like “they are”.",
    fix: same("they're"),
    unlessAfter: /\b(?:of|about|despite|than|for|with|by|on|to|from|before|after|and)\s+$/iu,
  },
  {
    rule: "WhoseToWhos",
    pattern: /(?:^|[.!?“"‘]\s*)(whose)(?=\s+(?:there|here|coming|knocking|asking)\s*[?!])/diu,
    reason: "“Whose” asks who owns it. This looks like “who is”.",
    fix: same("who's"),
  },
  {
    rule: "WhosToWhose",
    pattern:
      /(?<!\p{L})(who['’]s)(?=\s+(?!there|here|that|this)\p{L}+\s+(?:is|was)\s+(?:this|that|it)\b)/diu,
    reason: "“Who’s” means “who is”. This looks like “whose”.",
    fix: same("whose"),
  },
  {
    rule: "ToToToo",
    pattern:
      /(?<=\b(?:is|was|it['’]s|were|are|be|far|been)\s)(to)(?=\s+(?:late|early|soon|much|tired|weak|young|old)\s*(?:[.,!?;”"]|now\b|for\b|to\b))/diu,
    reason: "“Too” means more than enough.",
    fix: same("too"),
  },
  {
    rule: "UseToToUsedTo",
    pattern:
      /(?<!\p{L})(?:I|you|he|she|it|we|they)\s+(use)(?=\s+to\s+(?:be|have|live|go|come|do|say|love|think|play|sit|watch|tell|work|make|take)\b)/diu,
    reason: "A habit in the past is “used to”.",
    fix: same("used"),
    unlessAfter: /\b(?:did|didn['’]t|not)\s+$/iu,
  },
  {
    rule: "SeenToSaw",
    pattern: /(?<!\p{L})(?:I|he|she|we|they)\s+(seen)(?!\p{L})/diu,
    reason: "“Seen” needs “have” or “had” before it.",
    fix: same("saw"),
    narrationOnly: true,
    unlessAfter:
      /(?:\b(?:have|has|had|having|be|was|were|is|are)|['’]d|n['’]t)\s+(?:\p{L}+\s+)?$/iu,
  },
  {
    rule: "LaidToLay",
    pattern:
      /(?<!\p{L})(?:I|he|she|we|they)\s+(laid)(?=\s+down(?:\s+(?:on|in|beside|next|and|to\s+(?:sleep|rest))\b|\s*[.,;]))/diu,
    reason: "A person “lay” down. “Laid” needs something put down.",
    fix: same("lay"),
    narrationOnly: true,
    unlessAfter: /(?:\b(?:have|has|had|be|was|were|what|that|which)|['’]d)\s+$/iu,
  },
  {
    rule: "PluralWas",
    pattern:
      /(?:^|[.!?;]\s+)(?:The\s+|Two\s+|Three\s+)?(?:men|women|children|people)\s+(was)(?!\p{L})/diu,
    reason: "More than one takes “were”.",
    fix: same("were"),
    narrationOnly: true,
  },
  {
    rule: "PluralNounWas",
    // Words that end in s and are still one thing: “the news was”, “the glass was”.
    pattern:
      /(?:^|[.!?;]\s+)(?:The|These|Those|His|Her|Their|My|Our)\s+(?!(?:news|lens|series|species|means|summons|gallows|barracks|crossroads|headquarters|mews|works)\s)\p{Ll}{2,}(?<![saiuo])s\s+(was)(?!\p{L})/du,
    reason: "More than one takes “were”.",
    fix: same("were"),
    narrationOnly: true,
  },
  {
    rule: "PluralVerb",
    pattern: new RegExp(
      `(?:^|[.!?;]\\s+)(?:(?:The|These|Those|Two|Three|Some|Many|Most|All|His|Her|Their)\\s+)(?:men|women|children|people)\\s+(is|has|does|goes|${SINGULAR_VERBS})(?!\\p{L})`,
      "du",
    ),
    reason: "More than one takes the plain verb, such as “play”.",
    fix: (word) => [PLURAL_OF[word] ?? word.replace(/s$/u, "")],
    narrationOnly: true,
  },
  {
    rule: "ThereWasMany",
    pattern:
      /(?<!\p{L})there\s+(was)(?=\s+(?:two|three|four|five|six|seven|eight|nine|ten|many|several)\s+(?!(?:inches|feet|miles|yards|hours|minutes|days|weeks|months|years|dollars|pounds)\b)(?:\p{L}+s|men|women|children|people)(?!\p{L}))/diu,
    reason: "More than one takes “were”.",
    fix: same("were"),
    narrationOnly: true,
  },
  {
    rule: "BetweenYouAndMe",
    pattern: /\bbetween\s+(?:you|him|her|them)\s+and\s+(I)(?![\p{L}'’])/diu,
    reason: "After “between”, use “me”.",
    fix: () => ["me"],
    narrationOnly: true,
  },
];

function likeCase(source: string, fixed: string): string {
  return source[0] !== source[0]?.toLowerCase() ? fixed[0]!.toUpperCase() + fixed.slice(1) : fixed;
}

/**
 * The parts of a paragraph that someone is saying. Speech that runs on into the next
 * paragraph has no closing mark, so an open quotation lasts to the end.
 */
export function speechRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  let open = -1;
  let close = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    if (open < 0) {
      const before = text[i - 1] ?? " ";
      const starts = /[\s([—–-]/u.test(before);
      if (char === "“") close = "”";
      else if (char === '"') close = '"';
      // ’Tis and ’em start with a closing mark, so only ‘ can open British speech.
      else if (char === "‘" && starts) close = "’";
      else continue;
      open = i;
    } else if (char === close) {
      // Inside ‘…’ an apostrophe looks like the closing mark. Speech ends after punctuation.
      if (close === "’" && !/[.,!?…—–-]/u.test(text[i - 1] ?? "")) continue;
      ranges.push([open, i + 1]);
      open = -1;
    }
  }
  if (open >= 0) ranges.push([open, text.length]);
  return ranges;
}

/** Turns the engine's findings, and Joy's own rules, into what the writer sees. */
export function grammarIssues(text: string, lints: readonly RawLint[]): GrammarIssue[] {
  const speech = speechRanges(text);
  const spoken = (from: number, to: number) => speech.some(([s, e]) => from < e && to > s);
  const curly = text.includes("’") || !text.includes("'");
  const mark = (value: string) => (curly ? value.replace(/'/g, "’") : value);
  const found: GrammarIssue[] = [];
  const add = (issue: GrammarIssue) => {
    if (issue.to <= issue.from || issue.to > text.length) return;
    // The underline and its fix must stay on one line of the page.
    if (text.slice(issue.from, issue.to).includes("\n")) return;
    if (found.some((other) => issue.from < other.to && issue.to > other.from)) return;
    found.push(issue);
  };

  for (const own of OWN_RULES) {
    const scan = new RegExp(own.pattern.source, `${own.pattern.flags}g`);
    for (const match of text.matchAll(scan)) {
      const span = (match as RegExpMatchArray & { indices?: [number, number][] }).indices?.[1];
      if (!span) continue;
      const [from, to] = span;
      if (own.narrationOnly && spoken(from, to)) continue;
      if (own.unlessAfter?.test(text.slice(0, match.index))) continue;
      add({
        from,
        to,
        rule: own.rule,
        reason: own.reason,
        replacements: own.fix(text.slice(from, to)).map(mark),
      });
    }
  }

  for (const lint of lints) {
    if (NOISY.has(lint.rule) || STYLE_KINDS.has(lint.kind)) continue;
    const { start: from, end: to } = lint;
    if (NARRATION_KINDS.has(lint.kind) && !ALWAYS.has(lint.rule) && spoken(from, to)) continue;
    const word = text.slice(from, to);
    if (!fitsContext(lint.rule, text.slice(0, from), word, text.slice(to))) continue;
    const replacements = [...new Set(lint.replacements.map(mark))].filter((item) => item !== word);
    if (replacements.length === 0) continue;
    add({ from, to, rule: lint.rule, reason: plain(lint.message), replacements });
  }
  return found.sort((a, b) => a.from - b.from);
}

/** The engine writes its messages in Markdown. */
function plain(message: string): string {
  return message.replace(/`([^`]*)`/g, "“$1”").replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1");
}
