import { sceneAllowed, selectById, type PacketSource } from "@/data/aiPolicy";
import type { LibraryDoc } from "@/data/library";
import type { NodeMeta, OpenedProject, ProjectAi, SceneContent } from "@/data/types";
import { projectApi } from "@/persistence/api";
import { readSummary } from "./chatStorage";

export const LIBRARY_CHUNK_MIN_WORDS = 300;
export const LIBRARY_CHUNK_TARGET_WORDS = 380;
export const LIBRARY_CHUNK_MAX_WORDS = 500;
export const DEFAULT_LIBRARY_TOKEN_BUDGET = 1500;

export interface LibraryChunk {
  docId: string;
  docTitle: string;
  tags: string[];
  chunkIndex: number;
  text: string;
  words: number;
  tokens: number;
}

export interface LibraryQuery {
  question: string;
  selection?: string;
  sceneText?: string;
}

export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / 4);
}

export const scopes = {
  scene: "This scene",
  chapter: "This chapter",
  book: "This book",
  series: "Whole series",
};
export type Scope = keyof typeof scopes;

export function contextScenes(
  nodes: NodeMeta[],
  active: string | undefined,
  scope: Scope,
  ai: ProjectAi,
) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const activeChapter = byId.get(byId.get(active ?? "")?.parentId ?? "");
  const activeBook = byId.get(activeChapter?.parentId ?? "");
  const series = nodes.filter((node) => node.kind === "series");
  const activeSeriesId = activeBook?.parentId ?? (series.length === 1 ? series[0].id : null);
  return nodes
    .filter((scene) => {
      if (!sceneAllowed(byId, scene.id, ai.context)) return false;
      const chapter = byId.get(scene.parentId ?? "");
      const book = byId.get(chapter?.parentId ?? "");
      if (chapter?.kind !== "chapter" || book?.kind !== "book") return false;
      if (scope === "scene") return scene.id === active;
      if (scope === "chapter") return chapter.id === activeChapter?.id;
      if (scope === "book") return book.id === activeBook?.id;
      return activeSeriesId !== null && book.parentId === activeSeriesId;
    })
    .sort((a, b) => {
      // Story order: book, then chapter, then scene.
      const [chapterA, chapterB] = [byId.get(a.parentId ?? ""), byId.get(b.parentId ?? "")];
      const [bookA, bookB] = [
        byId.get(chapterA?.parentId ?? ""),
        byId.get(chapterB?.parentId ?? ""),
      ];
      return byOrder(bookA, bookB) || byOrder(chapterA, chapterB) || byOrder(a, b);
    });
}

function byOrder(a: NodeMeta | undefined, b: NodeMeta | undefined): number {
  if (!a || !b || a.id === b.id) return 0;
  return a.order - b.order || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

export function contextPlan(
  project: OpenedProject,
  scene: SceneContent | null,
  scope: Scope,
  ai: ProjectAi,
  canon: boolean,
  entries: PacketSource["entries"],
  providerKey?: string,
  library = false,
  libraryDocs: LibraryDoc[] = [],
) {
  const chapters = new Map(
    project.nodes.filter((node) => node.kind === "chapter").map((node) => [node.id, node.parentId]),
  );
  const scenes = contextScenes(project.nodes, scene?.id, scope, ai);
  const visibleEntries = canon ? selectById(entries, ai.context.entryIds) : [];
  const visibleLibrary =
    !ai.sanctuary && ai.privacy !== "off" && library
      ? libraryDocs.filter((doc) => doc.useInChat)
      : [];
  const key = JSON.stringify([
    ai.privacy,
    providerKey ?? ai.host,
    scope,
    canon,
    library,
    scenes.map(({ id, parentId }) => [id, parentId, chapters.get(parentId ?? "")]).sort(),
    visibleEntries.map(({ id }) => id).sort(),
    visibleLibrary.map(({ id }) => id).sort(),
  ]);
  return { scenes, entries: visibleEntries, library: visibleLibrary, key };
}

function keywords(text: string) {
  return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].filter(
    (word) =>
      ![
        "about",
        "could",
        "does",
        "have",
        "should",
        "that",
        "their",
        "there",
        "this",
        "through",
        "what",
        "when",
        "where",
        "which",
        "with",
        "would",
      ].includes(word),
  );
}

/** Stands in for a chapter that has no summary yet. */
function extract(body: string) {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const middle = Math.floor(paragraphs.length / 2);
  return [
    ...new Set([
      paragraphs[0]?.slice(0, 220),
      paragraphs[middle]?.slice(0, 180),
      paragraphs.at(-1)?.slice(-220),
    ]),
  ]
    .filter(Boolean)
    .join(" … ");
}

export interface ChapterText {
  id: string;
  title: string;
  body: string;
  /** Changes when the chapter's text does. */
  digest: string;
}

/** Shorter than a summary would be, so the chapter is sent as it is. */
export function isShort(body: string): boolean {
  return body.length <= 1200;
}

/** The text of each chapter in scope, in story order, without sealed or empty ones. */
export async function chapterTexts(
  project: OpenedProject,
  live: SceneContent | null,
  scenes: NodeMeta[],
  signal: AbortSignal,
  sealedChapterIds: string[] = [],
): Promise<ChapterText[]> {
  const api = await projectApi();
  const sealed = new Set(sealedChapterIds);
  const parts = new Map<string, string[]>();
  for (const scene of scenes) {
    signal.throwIfAborted();
    if (!scene.parentId || sealed.has(scene.parentId)) continue;
    const { body } = live?.id === scene.id ? live : await api.readScene(project.path, scene.id);
    if (!body.trim()) continue;
    const chapter = parts.get(scene.parentId) ?? [];
    chapter.push(`${scene.title}\n${body}`);
    parts.set(scene.parentId, chapter);
  }
  const chapters: ChapterText[] = [];
  for (const [id, texts] of parts) {
    signal.throwIfAborted();
    const body = texts.join("\n\n");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
    const digest = Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const title = project.nodes.find((node) => node.id === id)?.title ?? "Chapter";
    chapters.push({ id, title, body, digest });
  }
  return chapters;
}

export async function manuscriptContext(
  project: OpenedProject,
  live: SceneContent | null,
  scenes: NodeMeta[],
  scope: Scope,
  question: string,
  signal: AbortSignal,
  sealedChapterIds: string[] = [],
): Promise<PacketSource["scenes"]> {
  const api = await projectApi();
  const sealed = new Set(sealedChapterIds);
  const documents: PacketSource["scenes"] = [];
  if (scope === "scene" || scope === "chapter") {
    for (const scene of scenes) {
      signal.throwIfAborted();
      if (scene.parentId && sealed.has(scene.parentId)) continue;
      const { body } = live?.id === scene.id ? live : await api.readScene(project.path, scene.id);
      documents.push({
        id: scene.id,
        title: scene.title,
        body,
        chapterId: scene.parentId ?? undefined,
      });
    }
    return documents;
  }

  const terms = keywords(question);
  const ranked: { id: string; title: string; body: string; score: number }[] = [];
  for (const { id, title, body, digest } of await chapterTexts(
    project,
    live,
    scenes,
    signal,
    sealedChapterIds,
  )) {
    signal.throwIfAborted();
    const search = `${title} ${body}`.toLowerCase();
    const score = terms.filter((term) => search.includes(term)).length;
    ranked.push({ id, title, body, score });
    const summary = isShort(body) ? null : await readSummary(project.path, id);
    documents.push({
      id,
      chapterId: id,
      ...(isShort(body)
        ? { title, body }
        : summary?.model
          ? {
              title: `${title} (${summary.digest === digest ? "summary" : "summary from before its latest changes"})`,
              body: summary.text,
            }
          : { title: `${title} (opening, middle, and end only)`, body: extract(body) }),
    });
  }

  const currentChapter = scenes.find((scene) => scene.id === live?.id)?.parentId;
  ranked.sort(
    (a, b) =>
      b.score - a.score || Number(b.id === currentChapter) - Number(a.id === currentChapter),
  );
  // A short chapter is already there in full.
  const relevant = ranked
    .filter(({ body }) => !isShort(body))
    .slice(0, 2)
    .map(({ id, title, body }) => {
      if (body.length <= 12_000) return { id, title, body };
      const lower = body.toLowerCase();
      const matches = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0);
      const center = matches.length ? Math.min(...matches) : 0;
      const start = Math.min(Math.max(0, center - 3000), body.length - 12_000);
      return { id, title: `${title} (excerpt)`, body: body.slice(start, start + 12_000) };
    });
  return [...documents, ...relevant];
}

const LIBRARY_STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "all",
  "and",
  "any",
  "are",
  "before",
  "being",
  "both",
  "but",
  "can",
  "could",
  "did",
  "does",
  "each",
  "for",
  "from",
  "had",
  "has",
  "have",
  "her",
  "here",
  "hers",
  "him",
  "his",
  "how",
  "into",
  "its",
  "just",
  "like",
  "more",
  "most",
  "not",
  "now",
  "one",
  "only",
  "other",
  "our",
  "out",
  "over",
  "same",
  "she",
  "should",
  "some",
  "such",
  "than",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "too",
  "under",
  "very",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "will",
  "with",
  "would",
  "you",
  "your",
]);

function libraryKeywords(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter(
    (word) => !LIBRARY_STOP_WORDS.has(word),
  );
}

function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length;
}

interface Block {
  text: string;
  heading: boolean;
  words: number;
}

function splitLongParagraph(text: string): string[] {
  const sentences = text
    .match(/[^.!?]+(?:[.!?]+|$)/gu)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [text];
  const parts: string[] = [];
  let current = "";
  let currentWords = 0;

  const pushWordSlices = (chunk: string) => {
    const words = chunk.trim().split(/\s+/u).filter(Boolean);
    for (let i = 0; i < words.length; i += LIBRARY_CHUNK_TARGET_WORDS) {
      parts.push(words.slice(i, i + LIBRARY_CHUNK_TARGET_WORDS).join(" "));
    }
  };

  for (const sentence of sentences) {
    const words = countWords(sentence);
    if (words > LIBRARY_CHUNK_MAX_WORDS) {
      if (current) {
        parts.push(current);
        current = "";
        currentWords = 0;
      }
      pushWordSlices(sentence);
      continue;
    }
    if (
      current &&
      (currentWords + words > LIBRARY_CHUNK_MAX_WORDS ||
        (currentWords >= LIBRARY_CHUNK_MIN_WORDS &&
          currentWords + words > LIBRARY_CHUNK_TARGET_WORDS))
    ) {
      parts.push(current);
      current = sentence;
      currentWords = words;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
      currentWords += words;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function parseBlocks(body: string): Block[] {
  const lines = body.replace(/^\uFEFF/u, "").split(/\r?\n/);
  const blocks: Block[] = [];
  let paraLines: string[] = [];

  const flushParagraph = () => {
    const text = paraLines.join("\n").trim();
    paraLines = [];
    if (!text) return;
    const words = countWords(text);
    if (words > LIBRARY_CHUNK_MAX_WORDS) {
      for (const piece of splitLongParagraph(text)) {
        blocks.push({ text: piece, heading: false, words: countWords(piece) });
      }
    } else {
      blocks.push({ text, heading: false, words });
    }
  };

  for (const line of lines) {
    if (/^#{1,6}\s+\S/.test(line.trim())) {
      flushParagraph();
      const text = line.trim();
      blocks.push({ text, heading: true, words: countWords(text) });
    } else if (!line.trim()) {
      flushParagraph();
    } else {
      paraLines.push(line);
    }
  }
  flushParagraph();
  return blocks;
}

export function chunkLibraryDoc(
  doc: Pick<LibraryDoc, "id" | "title" | "body" | "tags">,
): LibraryChunk[] {
  const blocks = parseBlocks(doc.body);
  if (blocks.length === 0) return [];

  const rawChunks: { parts: string[]; words: number }[] = [];
  let current: { parts: string[]; words: number } = { parts: [], words: 0 };

  const flush = () => {
    if (current.parts.length === 0) return;
    rawChunks.push(current);
    current = { parts: [], words: 0 };
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    if (block.heading && current.words >= LIBRARY_CHUNK_MIN_WORDS) {
      flush();
    } else if (block.heading && current.words > 0) {
      const nextWords = blocks[i + 1] && !blocks[i + 1]!.heading ? blocks[i + 1]!.words : 0;
      if (current.words + block.words + nextWords > LIBRARY_CHUNK_MAX_WORDS) {
        flush();
      }
    } else if (
      current.words > 0 &&
      (current.words + block.words > LIBRARY_CHUNK_MAX_WORDS ||
        (current.words >= LIBRARY_CHUNK_MIN_WORDS &&
          current.words + block.words > LIBRARY_CHUNK_TARGET_WORDS))
    ) {
      flush();
    }
    current.parts.push(block.text);
    current.words += block.words;
  }
  flush();

  if (rawChunks.length > 1) {
    const last = rawChunks.at(-1)!;
    const prev = rawChunks.at(-2)!;
    if (last.words < 120 && prev.words + last.words <= LIBRARY_CHUNK_MAX_WORDS) {
      prev.parts.push(...last.parts);
      prev.words += last.words;
      rawChunks.pop();
    }
  }

  return rawChunks.map((chunk, chunkIndex) => {
    const text = chunk.parts.join("\n\n");
    return {
      docId: doc.id,
      docTitle: doc.title,
      tags: [...doc.tags],
      chunkIndex,
      text,
      words: chunk.words,
      tokens: estimateTokens(`Library: ${doc.title} (${doc.id})\n${text}`),
    };
  });
}

export function rankLibraryChunks(
  docs: LibraryDoc[],
  query: LibraryQuery,
  ai?: Pick<ProjectAi, "sanctuary" | "privacy">,
): (LibraryChunk & { score: number })[] {
  if (ai && (ai.sanctuary || ai.privacy === "off")) return [];
  const allowed = docs.filter((doc) => doc.useInChat);
  if (allowed.length === 0) return [];

  const questionTerms = libraryKeywords(query.question);
  const selectionTerms = libraryKeywords(query.selection ?? "");
  const sceneTerms = libraryKeywords(query.sceneText ?? "");

  const weighted = new Map<string, number>();
  for (const term of sceneTerms) weighted.set(term, Math.max(weighted.get(term) ?? 0, 1));
  for (const term of selectionTerms) weighted.set(term, Math.max(weighted.get(term) ?? 0, 2));
  for (const term of questionTerms) weighted.set(term, Math.max(weighted.get(term) ?? 0, 3));

  const ranked: (LibraryChunk & { score: number })[] = [];
  for (const doc of allowed) {
    const metaText = `${doc.title} ${doc.tags.join(" ")}`.toLowerCase();
    for (const chunk of chunkLibraryDoc(doc)) {
      const bodyLower = chunk.text.toLowerCase();
      let score = 0;
      for (const [term, weight] of weighted) {
        if (bodyLower.includes(term)) score += weight;
        if (metaText.includes(term)) score += weight;
      }
      ranked.push({ ...chunk, score });
    }
  }

  ranked.sort(
    (a, b) =>
      b.score - a.score || a.docTitle.localeCompare(b.docTitle) || a.chunkIndex - b.chunkIndex,
  );
  return ranked;
}

export function selectLibraryContext(
  docs: LibraryDoc[],
  query: LibraryQuery,
  options?: { tokenBudget?: number; ai?: Pick<ProjectAi, "sanctuary" | "privacy"> },
): {
  chunks: (LibraryChunk & { score: number })[];
  sources: { id: string; title: string }[];
  tokens: number;
} {
  const budget = Math.max(0, options?.tokenBudget ?? DEFAULT_LIBRARY_TOKEN_BUDGET);
  if (budget === 0) return { chunks: [], sources: [], tokens: 0 };
  const ranked = rankLibraryChunks(docs, query, options?.ai);
  if (ranked.length === 0) return { chunks: [], sources: [], tokens: 0 };

  const hasMatch = ranked.some((chunk) => chunk.score > 0);
  const pool = hasMatch ? ranked.filter((chunk) => chunk.score > 0) : ranked;

  const chosen: (LibraryChunk & { score: number })[] = [];
  let tokens = 0;
  for (const chunk of pool) {
    if (tokens + chunk.tokens > budget) continue;
    chosen.push(chunk);
    tokens += chunk.tokens;
  }

  const seen = new Set<string>();
  const sources: { id: string; title: string }[] = [];
  for (const chunk of chosen) {
    if (seen.has(chunk.docId)) continue;
    seen.add(chunk.docId);
    sources.push({ id: chunk.docId, title: chunk.docTitle });
  }
  return { chunks: chosen, sources, tokens };
}
