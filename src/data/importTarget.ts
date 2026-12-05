import type { ProjectApi } from "@/persistence/api";
import type { ImportedChapter } from "./importText";
import type { NodeMeta } from "./types";
import { countWords } from "./words";

/** Where imported chapters go: an existing book, or a new one under a series. */
export type ImportTarget =
  | { kind: "book"; bookId: string }
  | { kind: "new"; seriesId: string | null; title: string; seriesTitle?: string };

/**
 * Adds each chapter, with one scene holding its text, to the chosen book. A new
 * book is made first; with no series to put it in, a series is made too.
 * Returns every node created, in order, for the project store.
 */
export async function addImportedChapters(
  api: Pick<ProjectApi, "createNode" | "writeScene">,
  path: string,
  target: ImportTarget,
  chapters: ImportedChapter[],
): Promise<NodeMeta[]> {
  const created: NodeMeta[] = [];
  let bookId: string;
  if (target.kind === "book") {
    bookId = target.bookId;
  } else {
    let seriesId = target.seriesId;
    if (!seriesId) {
      const series = await api.createNode(path, null, "series", target.seriesTitle || "Series");
      created.push(series);
      seriesId = series.id;
    }
    const book = await api.createNode(path, seriesId, "book", target.title);
    created.push(book);
    bookId = book.id;
  }
  for (const chapter of chapters) {
    const chapterNode = await api.createNode(path, bookId, "chapter", chapter.title);
    const sceneNode = await api.createNode(path, chapterNode.id, "scene", chapter.title);
    const words = countWords(chapter.body);
    await api.writeScene(path, sceneNode.id, chapter.body, words, null, [], {
      ...sceneNode,
      wordCount: words,
    });
    created.push(chapterNode, { ...sceneNode, wordCount: words });
  }
  return created;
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
