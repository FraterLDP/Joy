import type { ProjectApi } from "@/persistence/api";
import type { ImportedChapter, ImportedScene } from "./importText";
import { splitScenes } from "./sceneBreaks";
import type { MarginNote, NodeMeta } from "./types";
import { countWords } from "./words";

/** Where imported chapters go: an existing book, or a new one under a series. */
export type ImportTarget =
  | { kind: "book"; bookId: string }
  | { kind: "new"; seriesId: string | null; title: string; seriesTitle?: string };

export interface ImportResult {
  /** Every node made or reused, in book order. */
  nodes: NodeMeta[];
  /** Where to start reading: the first chapter that is not front matter. */
  firstSceneId: string | null;
}

/**
 * Adds each chapter to the chosen book, with one scene for each part between scene
 * breaks. A new book is made first; with no series to put it in, a series is made too.
 * The empty Chapter 1 that a new book starts with becomes the first imported chapter.
 */
export async function addImportedChapters(
  api: Pick<ProjectApi, "createNode" | "readScene" | "renameNode" | "writeScene"> &
    Partial<Pick<ProjectApi, "writeChapterBody" | "writeSceneMeta">>,
  path: string,
  target: ImportTarget,
  chapters: ImportedChapter[],
  existing: NodeMeta[] = [],
): Promise<ImportResult> {
  const nodes: NodeMeta[] = [];
  let firstSceneId: string | null = null;
  let bookId: string;
  if (target.kind === "book") {
    bookId = target.bookId;
  } else {
    let seriesId = target.seriesId;
    if (!seriesId) {
      const series = await api.createNode(path, null, "series", target.seriesTitle || "Series");
      nodes.push(series);
      seriesId = series.id;
    }
    const book = await api.createNode(path, seriesId, "book", target.title);
    nodes.push(book);
    bookId = book.id;
  }
  let starter = await emptyStarter(api, path, existing, bookId);
  for (const chapter of chapters) {
    const chapterNode = starter
      ? await api.renameNode(path, starter.chapter.id, chapter.title)
      : await api.createNode(path, bookId, "chapter", chapter.title);
    nodes.push(chapterNode);
    if (chapter.synopsis) await api.writeChapterBody?.(path, chapterNode.id, chapter.synopsis);
    const scenes = scenesIn(chapter);
    for (const [index, body] of scenes.entries()) {
      const given = chapter.scenes?.[index];
      const title = given?.title || `Scene ${index + 1}`;
      let sceneNode: NodeMeta;
      if (!starter) sceneNode = await api.createNode(path, chapterNode.id, "scene", title);
      else if (!given) sceneNode = starter.scene;
      else sceneNode = await api.renameNode(path, starter.scene.id, title);
      starter = null;
      const words = countWords(body);
      const written = { ...sceneNode, wordCount: words };
      await api.writeScene(path, sceneNode.id, body, words, null, notesOf(given), written);
      if (given?.synopsis || given?.status || given?.labels?.length) {
        const { synopsis = "", status = "", labels = [] } = given;
        await api.writeSceneMeta?.(path, sceneNode.id, synopsis, status, labels);
      }
      nodes.push(written);
      if (!chapter.frontMatter) firstSceneId ??= sceneNode.id;
    }
  }
  return {
    nodes,
    firstSceneId: firstSceneId ?? nodes.find((node) => node.kind === "scene")?.id ?? null,
  };
}

function notesOf(scene: ImportedScene | undefined): MarginNote[] {
  return (scene?.notes ?? []).map((note) => ({
    id: crypto.randomUUID(),
    quote: note.quote || "From the imported project",
    body: note.body,
    created: new Date().toISOString(),
  }));
}

/** A title page can hold lines of stars, so front matter always stays whole. */
export function scenesIn(chapter: ImportedChapter): string[] {
  if (chapter.scenes?.length) return chapter.scenes.map((scene) => scene.body);
  return chapter.frontMatter ? [chapter.body] : splitScenes(chapter.body);
}

/** The untouched Chapter 1 and Scene 1 of a new book. Anything written or renamed is kept. */
async function emptyStarter(
  api: Pick<ProjectApi, "readScene">,
  path: string,
  nodes: NodeMeta[],
  bookId: string,
): Promise<{ chapter: NodeMeta; scene: NodeMeta } | null> {
  const chapters = nodes.filter((node) => node.kind === "chapter" && node.parentId === bookId);
  const chapter = chapters[0];
  if (chapters.length !== 1 || !chapter || chapter.title !== "Chapter 1") return null;
  const scenes = nodes.filter((node) => node.kind === "scene" && node.parentId === chapter.id);
  const scene = scenes[0];
  if (scenes.length !== 1 || !scene || scene.title !== "Scene 1") return null;
  const { body, notes, snapshots } = await api.readScene(path, scene.id);
  return body.trim() || notes.length || snapshots.length ? null : { chapter, scene };
}

/** Puts changed nodes in place of their old copies and adds the new ones. */
export function mergeNodes(nodes: NodeMeta[], changed: NodeMeta[]): NodeMeta[] {
  const byId = new Map(changed.map((node) => [node.id, node]));
  const known = new Set(nodes.map((node) => node.id));
  return [
    ...nodes.map((node) => byId.get(node.id) ?? node),
    ...changed.filter((node) => !known.has(node.id)),
  ];
}

export interface BookChoice {
  id: string;
  label: string;
}

/** Every book, labelled with its series when the project has more than one series. */
export function bookChoices(nodes: NodeMeta[]): BookChoice[] {
  const series = nodes.filter((node) => node.kind === "series");
  return nodes
    .filter((node) => node.kind === "book")
    .map((book) => {
      const parent = series.find((item) => item.id === book.parentId);
      return {
        id: book.id,
        label: series.length > 1 && parent ? `${book.title} · ${parent.title}` : book.title,
      };
    });
}

/** The book that holds the open scene, or the first book. Null when there are none. */
export function defaultBookId(nodes: NodeMeta[], activeId: string | null): string | null {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let current = activeId ? byId.get(activeId) : undefined;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    if (current.kind === "book") return current.id;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return nodes.find((node) => node.kind === "book")?.id ?? null;
}

/**
 * "Nemeton draft_2.docx" → "Nemeton draft 2". Hyphens count as spaces only in a
 * slug with no spaces ("the-hallowed-veil.md"), so "Forty-Seven Bells" keeps its own.
 */
export function bookTitleFromFile(fileName: string): string {
  let title = fileName.replace(/\.[^.]+$/, "").replace(/_+/g, " ");
  if (!/\s/.test(title.trim())) title = title.replace(/-+/g, " ");
  title = title.replace(/\s+/g, " ").trim();
  return title || "Imported book";
}
