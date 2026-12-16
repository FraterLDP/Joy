export interface SceneMetaCard {
  id: string;
  synopsis: string;
  status: string;
  labels: string[];
}

export interface ManuscriptScene {
  id: string;
  title: string;
  words: number;
  synopsis: string;
  status: string;
  labels: string[];
}

export interface ManuscriptChapter {
  id: string;
  title: string;
  synopsis: string;
  words: number;
  scenes: ManuscriptScene[];
}

export interface ManuscriptBook {
  id: string;
  title: string;
  words: number;
  chapters: ManuscriptChapter[];
}

interface OutlineNode {
  id: string;
  kind: string;
  title: string;
  parentId: string | null;
  order: number;
  wordCount: number;
}

/** Chapters and scenes in binder order, with word totals for each chapter and book. */
export function manuscriptOutline(
  nodes: OutlineNode[],
  scenes: SceneMetaCard[],
  chapters: { id: string; synopsis: string }[],
): ManuscriptBook[] {
  const meta = new Map(scenes.map((scene) => [scene.id, scene]));
  const synopsis = new Map(chapters.map((chapter) => [chapter.id, chapter.synopsis.trim()]));
  const byParent = (kind: string, parentId: string) =>
    nodes
      .filter((node) => node.kind === kind && node.parentId === parentId)
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  return nodes
    .filter((node) => node.kind === "book")
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
    .map((book) => {
      const chapterRows = byParent("chapter", book.id).map((chapter) => {
        const sceneRows = byParent("scene", chapter.id).map((scene) => {
          const card = meta.get(scene.id);
          return {
            id: scene.id,
            title: scene.title,
            words: scene.wordCount,
            synopsis: card?.synopsis.trim() ?? "",
            status: card?.status.trim() ?? "",
            labels: card?.labels ?? [],
          };
        });
        return {
          id: chapter.id,
          title: chapter.title,
          synopsis: synopsis.get(chapter.id) ?? "",
          words: sceneRows.reduce((sum, scene) => sum + scene.words, 0),
          scenes: sceneRows,
        };
      });
      return {
        id: book.id,
        title: book.title,
        words: chapterRows.reduce((sum, chapter) => sum + chapter.words, 0),
        chapters: chapterRows,
      };
    });
}
