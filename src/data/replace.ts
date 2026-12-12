import type { NodeMeta } from "@/data/types";

export type ReplaceScope = "project" | "book" | "chapter";

export interface ReplaceQuery {
  find: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  scope: ReplaceScope;
  scopeId: string | null;
}

export interface TextMatch {
  id: string;
  sceneId: string;
  sceneTitle: string;
  start: number;
  end: number;
  snippet: string;
}

export interface SceneCount {
  sceneId: string;
  title: string;
  count: number;
}

interface SceneBody {
  id: string;
  title: string;
  kind: string;
  body: string;
}

const WORD_EDGE = "[\\p{L}\\p{N}'’]";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pattern(query: ReplaceQuery): RegExp | null {
  if (!query.find) return null;
  const core = escapeRegExp(query.find);
  const source = query.wholeWord ? `(?<!${WORD_EDGE})${core}(?!${WORD_EDGE})` : core;
  return new RegExp(source, query.caseSensitive ? "gu" : "giu");
}

function snippet(body: string, start: number, end: number): string {
  const from = Math.max(0, start - 24);
  const to = Math.min(body.length, end + 24);
  const text = body.slice(from, to).replace(/\s+/g, " ");
  return `${from > 0 ? "…" : ""}${text}${to < body.length ? "…" : ""}`;
}

/** Chapter and book for every scene, from the binder's parent links. */
export function scenePlaces(
  nodes: Pick<NodeMeta, "id" | "kind" | "parentId">[],
): Map<string, { chapterId: string | null; bookId: string | null }> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const places = new Map<string, { chapterId: string | null; bookId: string | null }>();
  for (const node of nodes) {
    if (node.kind !== "scene") continue;
    const chapter = node.parentId ? byId.get(node.parentId) : undefined;
    const book = chapter?.parentId ? byId.get(chapter.parentId) : undefined;
    places.set(node.id, {
      chapterId: chapter?.kind === "chapter" ? chapter.id : null,
      bookId: book?.kind === "book" ? book.id : null,
    });
  }
  return places;
}

export function findInScenes(
  nodes: Pick<NodeMeta, "id" | "kind" | "parentId">[],
  prose: SceneBody[],
  query: ReplaceQuery,
): TextMatch[] {
  const expression = pattern(query);
  if (!expression) return [];
  const places = scenePlaces(nodes);
  const matches: TextMatch[] = [];
  for (const scene of prose) {
    if (scene.kind !== "scene") continue;
    const place = places.get(scene.id);
    if (query.scope === "book" && place?.bookId !== query.scopeId) continue;
    if (query.scope === "chapter" && place?.chapterId !== query.scopeId) continue;
    expression.lastIndex = 0;
    for (const found of scene.body.matchAll(expression)) {
      const start = found.index ?? 0;
      const end = start + found[0].length;
      matches.push({
        id: `${scene.id}:${start}`,
        sceneId: scene.id,
        sceneTitle: scene.title,
        start,
        end,
        snippet: snippet(scene.body, start, end),
      });
    }
  }
  return matches;
}

export function countsByScene(matches: TextMatch[]): SceneCount[] {
  const order: string[] = [];
  const counts = new Map<string, SceneCount>();
  for (const match of matches) {
    const current = counts.get(match.sceneId);
    if (current) {
      current.count += 1;
    } else {
      order.push(match.sceneId);
      counts.set(match.sceneId, { sceneId: match.sceneId, title: match.sceneTitle, count: 1 });
    }
  }
  return order.map((id) => counts.get(id)!);
}

/** Replaces the chosen ranges in one scene. Later ranges are applied first so indexes stay put. */
export function replaceRanges(
  body: string,
  ranges: { start: number; end: number }[],
  replacement: string,
): string {
  const ordered = [...ranges].sort((a, b) => b.start - a.start);
  let next = body;
  for (const range of ordered) {
    if (range.start < 0 || range.end > next.length || range.start > range.end) continue;
    next = next.slice(0, range.start) + replacement + next.slice(range.end);
  }
  return next;
}

export function sameMatch(
  body: string,
  match: TextMatch,
  find: string,
  caseSensitive: boolean,
): boolean {
  const slice = body.slice(match.start, match.end);
  return caseSensitive ? slice === find : slice.toLocaleLowerCase() === find.toLocaleLowerCase();
}
