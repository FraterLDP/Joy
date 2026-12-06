import { sceneAllowed, selectById, type PacketSource } from "@/data/aiPolicy";
import type { NodeMeta, OpenedProject, ProjectAi, SceneContent } from "@/data/types";
import { projectApi } from "@/persistence/api";
import { readSummary, saveSummary } from "./chatStorage";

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
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function contextPlan(
  project: OpenedProject,
  scene: SceneContent | null,
  scope: Scope,
  ai: ProjectAi,
  canon: boolean,
  entries: PacketSource["entries"],
  providerKey?: string,
) {
  const chapters = new Map(
    project.nodes.filter((node) => node.kind === "chapter").map((node) => [node.id, node.parentId]),
  );
  const scenes = contextScenes(project.nodes, scene?.id, scope, ai);
  const visibleEntries = canon ? selectById(entries, ai.context.entryIds) : [];
  const key = JSON.stringify([
    ai.privacy,
    providerKey ?? ai.host,
    scope,
    canon,
    scenes.map(({ id, parentId }) => [id, parentId, chapters.get(parentId ?? "")]).sort(),
    visibleEntries.map(({ id }) => id).sort(),
  ]);
  return { scenes, entries: visibleEntries, key };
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

function summarize(body: string) {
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

export async function manuscriptContext(
  project: OpenedProject,
  live: SceneContent | null,
  scenes: NodeMeta[],
  scope: Scope,
  question: string,
  signal: AbortSignal,
): Promise<PacketSource["scenes"]> {
  const api = await projectApi();
  const documents: PacketSource["scenes"] = [];
  const chapters = new Map<string, string[]>();
  for (const scene of scenes) {
    signal.throwIfAborted();
    const body = (live?.id === scene.id ? live : await api.readScene(project.path, scene.id)).body;
    if (scope === "scene" || scope === "chapter") {
      documents.push({ id: scene.id, title: scene.title, body });
    } else if (scene.parentId) {
      const parts = chapters.get(scene.parentId) ?? [];
      parts.push(`${scene.title}\n${body}`);
      chapters.set(scene.parentId, parts);
    }
  }
  if (!chapters.size) return documents;

  const terms = keywords(question);
  const ranked: { id: string; title: string; body: string; score: number }[] = [];
  for (const [id, parts] of chapters) {
    signal.throwIfAborted();
    const title = project.nodes.find((node) => node.id === id)?.title ?? "Chapter";
    const body = parts.join("\n\n");
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
    const digest = Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    signal.throwIfAborted();
    const existing = await readSummary(project.path, id);
    const text = existing?.digest === digest ? existing.text : summarize(body);
    if (existing?.digest !== digest) {
      signal.throwIfAborted();
      await saveSummary(project.path, id, { digest, text });
    }
    const search = `${title} ${body}`.toLowerCase();
    const score = terms.filter((term) => search.includes(term)).length;
    ranked.push({ id, title, body, score });
    documents.push({ id, title: `${title} (local summary)`, body: text });
  }

  const currentChapter = scenes.find((scene) => scene.id === live?.id)?.parentId;
  ranked.sort(
    (a, b) =>
      b.score - a.score || Number(b.id === currentChapter) - Number(a.id === currentChapter),
  );
  const relevant = ranked.slice(0, 2).map(({ id, title, body }) => {
    if (body.length <= 12_000) return { id, title, body };
    const lower = body.toLowerCase();
    const matches = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0);
    const center = matches.length ? Math.min(...matches) : 0;
    const start = Math.min(Math.max(0, center - 3000), body.length - 12_000);
    return { id, title: `${title} (excerpt)`, body: body.slice(start, start + 12_000) };
  });
  return [...documents, ...relevant];
}
