import {
  extractCandidates,
  mergeSuggestedLinks,
  stripNamePossessive,
  type KnownName,
  type ManuscriptReading,
  type SuggestedLink,
} from "./extract";
import { childrenOf } from "./tree";
import { fieldsFor, templatesFor, type EntryTemplate } from "./templates";
import type { NodeMeta } from "./types";
import type { CanonEntry, CanonField } from "./worldTypes";

/**
 * Canon fill: read the manuscript already in the project and propose canon cards.
 * Everything here is pure. The desk decides what is sent and what is written.
 */

export interface ChapterText {
  chapterId: string;
  chapterTitle: string;
  bookId: string;
  bookTitle: string;
  text: string;
}

export interface FillChunk {
  chapterId: string;
  chapterTitle: string;
  part: number;
  parts: number;
  text: string;
}

export interface ProposedField {
  key: string;
  label: string;
  value: string;
  sources: string[];
}

export interface Proposal {
  /** Stable key for the review list. The normalized first name. */
  key: string;
  name: string;
  entryType: string;
  aliases: string[];
  summary: string;
  fields: ProposedField[];
  /** Chapter titles the card was seen in, in reading order. */
  sources: string[];
  /** A line from the book, for name-scan cards. */
  sample: string;
  count: number;
  existingId: string | null;
}

export interface ParseResult {
  proposals: Proposal[];
  problem: string | null;
}

/** Chapters of one book, or of every book, in reading order, with their scenes joined. */
export function chaptersInOrder(
  nodes: NodeMeta[],
  bodies: Map<string, string>,
  bookId: string | null,
): ChapterText[] {
  const books: NodeMeta[] = [];
  const walk = (parentId: string | null) => {
    for (const node of childrenOf(nodes, parentId)) {
      if (node.kind === "book") books.push(node);
      else if (node.kind === "series") walk(node.id);
    }
  };
  walk(null);
  const chosen = bookId === null ? books : books.filter((book) => book.id === bookId);
  const chapters: ChapterText[] = [];
  for (const book of chosen) {
    for (const chapter of childrenOf(nodes, book.id, "chapter")) {
      const text = childrenOf(nodes, chapter.id, "scene")
        .map((scene) => (bodies.get(scene.id) ?? "").trim())
        .filter(Boolean)
        .join("\n\n");
      if (!text) continue;
      chapters.push({
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        bookId: book.id,
        bookTitle: book.title,
        text,
      });
    }
  }
  return chapters;
}

/** Split each chapter on paragraph breaks so no part is longer than maxChars. */
export function chunkChapters(
  chapters: (Partial<ChapterText> & Pick<ChapterText, "chapterId" | "chapterTitle" | "text">)[],
  maxChars: number,
): FillChunk[] {
  const limit = Math.max(500, maxChars);
  const chunks: FillChunk[] = [];
  for (const chapter of chapters) {
    const pieces: string[] = [];
    let current = "";
    for (const paragraph of chapter.text.split(/\n\s*\n/)) {
      const parts = paragraph.length > limit ? hardSplit(paragraph, limit) : [paragraph];
      for (const part of parts) {
        if (current && current.length + part.length + 2 > limit) {
          pieces.push(current);
          current = "";
        }
        current = current ? `${current}\n\n${part}` : part;
      }
    }
    if (current.trim()) pieces.push(current);
    pieces.forEach((text, index) =>
      chunks.push({
        chapterId: chapter.chapterId,
        chapterTitle: chapter.chapterTitle,
        part: index + 1,
        parts: pieces.length,
        text,
      }),
    );
  }
  return chunks;
}

function hardSplit(text: string, limit: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf(" ", limit);
    if (cut < limit / 2) cut = limit;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

export function chunkLabel(chunk: Pick<FillChunk, "chapterTitle" | "part" | "parts">): string {
  return chunk.parts > 1
    ? `${chunk.chapterTitle} (part ${chunk.part} of ${chunk.parts})`
    : chunk.chapterTitle;
}

/** About four characters to a token. Good enough for a size estimate. */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

export const FILL_SYSTEM =
  "You build a story bible from a novelist's own manuscript. Use only the text you are given. " +
  "Do not invent facts, do not guess, and do not write new prose. Answer with JSON only.";

/** The instruction sent with every part. It names the entry types and their fields. */
export function fillQuestion(templates: EntryTemplate[], known: KnownName[]): string {
  const types = templatesFor(templates)
    .map(
      (template) =>
        `- ${template.slug}: ${template.fields.map((field) => `${field.key} (${field.label})`).join(", ") || "note"}`,
    )
    .join("\n");
  const names = known
    .slice(0, 300)
    .map((item) => (item.aliases.length ? `${item.name} (${item.aliases.join(", ")})` : item.name))
    .join("; ");
  return [
    "List the named characters, places, factions, items and other story elements that appear in this passage.",
    "Entry types and the fields each one has:",
    types,
    "Answer with one JSON object and nothing else, in this shape:",
    '{"entries":[{"name":"Full name","type":"character","aliases":["other names used"],"summary":"One or two sentences on who or what this is, from this passage.","fields":{"role":"..."}}]}',
    "Rules: fill fields from explicit statements or strong evidence in the passage. Leave a field blank when there is too little evidence. Use the type names above, and omit possessive endings from names. Skip common words and unnamed passing mentions.",
    "For characters, infer role from what they do, desire from what they pursue, fear from what they avoid, and voice from recurring habits in their dialogue. For places, use geography, weather and sensory details. For each inferred field, include a brief supporting detail in its value.",
    names ? `Already in the story bible, use these exact names when they appear: ${names}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

const TYPE_WORDS: Record<string, string> = {
  person: "character",
  people: "character",
  characters: "character",
  npc: "character",
  location: "place",
  locations: "place",
  places: "place",
  city: "place",
  town: "place",
  region: "place",
  country: "place",
  realm: "place",
  organization: "faction",
  organisation: "faction",
  group: "faction",
  order: "faction",
  house: "faction",
  clan: "faction",
  tribe: "faction",
  factions: "faction",
  object: "item",
  artifact: "item",
  artefact: "item",
  weapon: "item",
  items: "item",
  animal: "creature",
  monster: "creature",
  species: "creature",
  beast: "creature",
  deity: "religion",
  god: "religion",
  goddess: "religion",
  faith: "religion",
  spell: "magic",
  power: "magic",
  history: "event",
  battle: "event",
  war: "event",
  legend: "lore",
  myth: "lore",
  concept: "lore",
};

/** Map whatever type word came back to an entry type the project has. */
export function normalizeType(raw: unknown, templates: EntryTemplate[]): string {
  const word = String(raw ?? "")
    .trim()
    .toLowerCase();
  const all = templatesFor(templates);
  const direct = all.find(
    (template) =>
      template.slug === word || template.id === word || template.name.toLowerCase() === word,
  );
  if (direct) return direct.slug;
  const mapped = TYPE_WORDS[word] ?? TYPE_WORDS[word.replace(/s$/, "")];
  if (mapped && all.some((template) => template.slug === mapped)) return mapped;
  if (all.some((template) => template.slug === word.replace(/s$/, "")))
    return word.replace(/s$/, "");
  return all.some((template) => template.slug === "lore") ? "lore" : (all[0]?.slug ?? "lore");
}

export function normalizeName(name: string): string {
  return stripNamePossessive(name.trim())
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clean(value: unknown, max: number): string {
  if (value === null || value === undefined) return "";
  const text = Array.isArray(value)
    ? value.map((item) => String(item)).join(", ")
    : typeof value === "object"
      ? Object.values(value as Record<string, unknown>)
          .map((item) => String(item))
          .join(", ")
      : String(value);
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (/^(n\/a|none|unknown|null|undefined|-)$/i.test(trimmed)) return "";
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

/** Pull the JSON value out of a model answer: code fences, chatter and a cut-off end included. */
export function extractJson(raw: string): unknown {
  const text = raw
    .replace(/```(?:json)?/gi, "")
    .replace(/^\uFEFF/, "")
    .trim();
  const start = text.search(/[[{]/);
  if (start < 0) throw new Error("no JSON");
  const body = text.slice(start);
  const tries = [body, body.slice(0, body.lastIndexOf(body[0] === "{" ? "}" : "]") + 1)];
  // A cut-off answer: close it after the last complete card.
  let cut = body.lastIndexOf("}");
  for (let attempt = 0; attempt < 6 && cut > 0; attempt += 1) {
    const head = body.slice(0, cut + 1);
    tries.push(`${head}]}`, `${head}]`, `${head}}]}`);
    cut = body.lastIndexOf("}", cut - 1);
  }
  for (const attempt of tries) {
    for (const candidate of [attempt, attempt.replace(/,\s*([}\]])/g, "$1")]) {
      try {
        return JSON.parse(candidate);
      } catch {
        // try the next repair
      }
    }
  }
  throw new Error("unreadable JSON");
}

function listFrom(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["entries", "cards", "items", "results", "canon"]) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
    if (typeof record.name === "string") return [record];
  }
  return null;
}

/** Read a model answer into proposals for one part of a chapter. Bad cards are skipped. */
export function parseProposals(
  raw: string,
  templates: EntryTemplate[],
  source: string,
): ParseResult {
  let value: unknown;
  try {
    value = extractJson(raw);
  } catch {
    return { proposals: [], problem: "The model's answer was not readable JSON." };
  }
  const list = listFrom(value);
  if (!list) return { proposals: [], problem: "The model's answer had no list of entries." };
  const proposals: Proposal[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = stripNamePossessive(clean(record.name ?? record.title, 80));
    if (!name || normalizeName(name).length < 2) continue;
    const entryType = normalizeType(record.type ?? record.entryType ?? record.kind, templates);
    const aliases = (Array.isArray(record.aliases) ? record.aliases : [])
      .map((alias) => clean(alias, 80))
      .filter((alias) => alias && normalizeName(alias) !== normalizeName(name));
    const raws =
      record.fields && typeof record.fields === "object" && !Array.isArray(record.fields)
        ? (record.fields as Record<string, unknown>)
        : {};
    const lookup = new Map(
      Object.entries(raws).map(([key, val]) => [key.toLowerCase().replace(/[\s_-]+/g, ""), val]),
    );
    const fields: ProposedField[] = fieldsFor(entryType, templates).map((field) => {
      const value = clean(
        lookup.get(field.key.toLowerCase()) ??
          lookup.get(field.label.toLowerCase().replace(/[\s_-]+/g, "")),
        400,
      );
      return { key: field.key, label: field.label, value, sources: value ? [source] : [] };
    });
    proposals.push({
      key: normalizeName(name),
      name,
      entryType,
      aliases: dedupe(aliases),
      summary: clean(record.summary ?? record.description ?? record.body, 600),
      fields,
      sources: [source],
      sample: "",
      count: 1,
      existingId: null,
    });
  }
  return { proposals: mergeProposals([], proposals), problem: null };
}

function dedupe(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = normalizeName(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function namesOf(proposal: Pick<Proposal, "name" | "aliases">): string[] {
  return [proposal.name, ...proposal.aliases].map(normalizeName).filter(Boolean);
}

function joinSummary(a: string, b: string): string {
  if (!a) return b;
  if (!b || a.toLowerCase().includes(b.toLowerCase())) return a;
  if (b.toLowerCase().includes(a.toLowerCase())) return b;
  const joined = `${a} ${b}`;
  return joined.length > 1200 ? a : joined;
}

/** Fold one proposal into another that names the same thing. */
export function combine(base: Proposal, next: Proposal): Proposal {
  const byKey = new Map(next.fields.map((field) => [field.key, field]));
  const fields = base.fields.map((field) => {
    const other = byKey.get(field.key);
    if (!other?.value) return field;
    if (!field.value) return { ...other };
    if (field.value.toLowerCase() === other.value.toLowerCase())
      return { ...field, sources: [...new Set([...field.sources, ...other.sources])] };
    return field;
  });
  const entryType =
    base.entryType === "lore" && next.entryType !== "lore" ? next.entryType : base.entryType;
  const aliases = dedupe([...base.aliases, next.name, ...next.aliases]).filter(
    (alias) => normalizeName(alias) !== normalizeName(base.name),
  );
  return {
    ...base,
    entryType,
    aliases,
    fields:
      entryType === base.entryType
        ? fields
        : next.fields.map(
            (field) => base.fields.find((item) => item.key === field.key && item.value) ?? field,
          ),
    summary: joinSummary(base.summary, next.summary),
    sources: [...new Set([...base.sources, ...next.sources])],
    sample: base.sample || next.sample,
    count: base.count + next.count,
    existingId: base.existingId ?? next.existingId,
  };
}

/** Merge new proposals into the running list. Cards that share a name or alias become one. */
export function mergeProposals(current: Proposal[], incoming: Proposal[]): Proposal[] {
  const out = current.map((proposal) => ({ ...proposal }));
  for (const proposal of incoming) {
    const names = new Set(namesOf(proposal));
    const index = out.findIndex((item) => namesOf(item).some((name) => names.has(name)));
    if (index < 0) out.push({ ...proposal });
    else out[index] = combine(out[index]!, proposal);
  }
  return out;
}

/** Point each proposal at the canon entry it names, if there is one. */
export function matchExisting(proposals: Proposal[], entries: CanonEntry[]): Proposal[] {
  const index = new Map<string, string>();
  for (const entry of entries) {
    for (const name of [entry.title, ...entry.aliases]) {
      const key = normalizeName(name);
      if (key && !index.has(key)) index.set(key, entry.id);
    }
  }
  return proposals.map((proposal) => {
    const hit = namesOf(proposal)
      .map((name) => index.get(name))
      .find(Boolean);
    return { ...proposal, existingId: hit ?? null };
  });
}

/** Change a proposal's type, carrying over fields that share a key. */
export function retype(
  proposal: Proposal,
  entryType: string,
  templates: EntryTemplate[],
): Proposal {
  const old = new Map(proposal.fields.map((field) => [field.key, field]));
  return {
    ...proposal,
    entryType,
    fields: fieldsFor(entryType, templates).map((field) => {
      const kept = old.get(field.key);
      return {
        key: field.key,
        label: field.label,
        value: kept?.value ?? "",
        sources: kept?.sources ?? [],
      };
    }),
  };
}

export function proposalBody(proposal: Proposal): string {
  if (proposal.summary) return proposal.summary;
  if (proposal.sources.length) return `First seen in ${proposal.sources[0]}.`;
  return "";
}

/** A new canon entry from an accepted proposal. */
export function entryFromProposal(
  proposal: Proposal,
  templates: EntryTemplate[],
  id: string,
  now: string,
): CanonEntry {
  const values = new Map(proposal.fields.map((field) => [field.key, field.value]));
  const fields: CanonField[] = fieldsFor(proposal.entryType, templates).map((field) => ({
    ...field,
    value: values.get(field.key) ?? "",
  }));
  return {
    id,
    entryType: proposal.entryType,
    title: proposal.name,
    aliases: dedupe(proposal.aliases),
    tags: [],
    secret: false,
    spoilerLevel: 0,
    fields,
    progressions: [],
    links: [],
    body: proposalBody(proposal),
    created: now,
    updated: now,
  };
}

/**
 * Fold a proposal into an existing entry. Nothing the writer wrote is replaced:
 * only empty fields are filled, names become aliases, and a summary is added under the body.
 */
export function applyToEntry(entry: CanonEntry, proposal: Proposal, now: string): CanonEntry {
  const values = new Map(proposal.fields.map((field) => [field.key, field.value]));
  const fields = entry.fields.map((field) =>
    field.value.trim() || !values.get(field.key)
      ? field
      : { ...field, value: values.get(field.key)! },
  );
  const aliases = dedupe([...entry.aliases, proposal.name, ...proposal.aliases]).filter(
    (alias) => normalizeName(alias) !== normalizeName(entry.title),
  );
  const summary = proposal.summary.trim();
  const body = !summary
    ? entry.body
    : !entry.body.trim()
      ? summary
      : entry.body.toLowerCase().includes(summary.toLowerCase())
        ? entry.body
        : `${entry.body.trimEnd()}\n\n${summary}`;
  return { ...entry, fields, aliases, body, updated: now };
}

/** What Accept would change on an existing entry, for the review list. */
export function changesFor(entry: CanonEntry, proposal: Proposal): string[] {
  const next = applyToEntry(entry, proposal, entry.updated);
  const changes: string[] = [];
  const filled = next.fields.filter(
    (field, index) => field.value !== entry.fields[index]?.value,
  ).length;
  if (filled) changes.push(`${filled} empty ${filled === 1 ? "field" : "fields"} filled`);
  const added = next.aliases.length - entry.aliases.length;
  if (added > 0) changes.push(`${added} ${added === 1 ? "name" : "names"} added`);
  if (next.body !== entry.body) changes.push("summary added");
  return changes;
}

/** Words that open sentences often enough to slip past the lower-case check. */
const OPENERS = new Set(
  "perhaps yes no maybe then when where why how now still even just once after before oh well indeed suddenly finally later meanwhile instead together nothing everything something someone everyone".split(
    " ",
  ),
);

/** Non-AI scan: names that appear in the chapters, with the chapter they first show up in. */
export function scanForNames(
  chapters: ChapterText[],
  known: KnownName[],
  dismissed: string[],
  templates: EntryTemplate[],
  entryType = "character",
): Proposal[] {
  const text = chapters.map((chapter) => chapter.text).join("\n\n");
  const set = new Set(dismissed.map((name) => name.toLowerCase()));
  const lowerCounts = new Map<string, number>();
  for (const match of text.matchAll(/\b[\p{Ll}][\p{L}'’]*\b/gu)) {
    lowerCounts.set(match[0], (lowerCounts.get(match[0]) ?? 0) + 1);
  }
  return (
    extractCandidates(text, known)
      .filter((candidate) => !set.has(candidate.name.toLowerCase()))
      // A one-word "name" that is mostly written in lower case is an ordinary word at the start of
      // a sentence ("There", "What", "We"), not a name.
      .filter(
        (candidate) =>
          candidate.existingId ||
          candidate.name.includes(" ") ||
          ((lowerCounts.get(candidate.name.toLowerCase()) ?? 0) * 2 < candidate.count &&
            !OPENERS.has(candidate.name.toLowerCase()) &&
            !/^I['’]/.test(candidate.name)),
      )
      .map((candidate) => {
        const first = chapters.find((chapter) => chapter.text.includes(candidate.name));
        return {
          key: normalizeName(candidate.name),
          name: candidate.name,
          entryType,
          aliases: [],
          summary: "",
          fields: fieldsFor(entryType, templates).map((field) => ({
            key: field.key,
            label: field.label,
            value: "",
            sources: [],
          })),
          sources: first ? [first.chapterTitle] : [],
          sample: candidate.sample,
          count: candidate.count,
          existingId: candidate.existingId ?? null,
        };
      })
  );
}

/** Drop proposals whose name the writer set aside. */
export function withoutDismissed(proposals: Proposal[], dismissed: string[]): Proposal[] {
  const set = new Set(dismissed.map((name) => normalizeName(name)));
  return proposals.filter((proposal) => !set.has(normalizeName(proposal.name)));
}

/** Cards for the review list: characters, places, mention counts, and a sample sentence. */
export function proposalsFromReading(
  reading: ManuscriptReading,
  templates: EntryTemplate[],
): Proposal[] {
  const seen = new Map(reading.appearances.map((item) => [item.name, item]));
  const card = (
    candidate: ManuscriptReading["characters"][number],
    entryType: string,
  ): Proposal => {
    const where = seen.get(candidate.name);
    const sources = where ? [...new Set([where.first, where.last].filter(Boolean))] : [];
    return {
      key: normalizeName(candidate.name),
      name: candidate.name,
      entryType,
      aliases: candidate.aliases ?? [],
      summary: "",
      fields: fieldsFor(entryType, templates).map((field) => ({
        key: field.key,
        label: field.label,
        value: "",
        sources: [],
      })),
      sources,
      sample: candidate.sample,
      count: candidate.count,
      existingId: candidate.existingId ?? null,
    };
  };
  return [
    ...reading.characters.map((candidate) => card(candidate, "character")),
    ...reading.places.map((candidate) => card(candidate, "place")),
  ];
}

export { mergeSuggestedLinks, type SuggestedLink };

export function dismissName(dismissed: string[], name: string): string[] {
  return [...new Set([...dismissed, name.toLowerCase()])];
}

/** Bring set-aside names back. Matching ignores case. */
export function restoreDismissed(dismissed: string[], names: string[]): string[] {
  const set = new Set(names.map((name) => name.toLowerCase()));
  return dismissed.filter((name) => !set.has(name.toLowerCase()));
}
