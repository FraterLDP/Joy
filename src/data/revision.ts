import { plainProse } from "./manuscriptText";
import { countStyle, type StyleCounts, type StyleHit } from "./styleReport";
import type { MarginNote, NodeMeta } from "./types";

export interface RevisionPass {
  id: string;
  name: string;
  /** What to look for on this pass. */
  ask: string;
  /** Chapters already read on this pass. */
  chapters: string[];
}

export interface RevisionTodo {
  id: string;
  text: string;
  done: boolean;
  sceneId: string | null;
}

export interface RevisionFile {
  passes: RevisionPass[];
  todos: RevisionTodo[];
}

export const emptyRevision = (): RevisionFile => ({ passes: [], todos: [] });

/** A usual order of work, largest questions first. The writer can change every word of it. */
export const USUAL_PASSES: Pick<RevisionPass, "name" | "ask">[] = [
  { name: "Story", ask: "What changes in this chapter? If nothing does, cut it or join it." },
  { name: "People", ask: "What does each person want here, and do they sound like themselves?" },
  { name: "Scenes", ask: "Does it start late and leave early? Can the reader see the place?" },
  { name: "Lines", ask: "Read it aloud. Change whatever makes you stumble." },
  { name: "Last read", ask: "Spelling, punctuation, and everything still marked." },
];

const text = (value: unknown, limit: number) =>
  typeof value === "string" ? value.trim().slice(0, limit) : "";

export function normalizeRevision(value: unknown): RevisionFile {
  const file = (value ?? {}) as Partial<Record<"passes" | "todos", unknown>>;
  const rows = (list: unknown) =>
    (Array.isArray(list) ? list : []).filter(
      (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
    );
  return {
    passes: rows(file.passes)
      .map((row) => ({
        id: text(row.id, 80),
        name: text(row.name, 80),
        ask: text(row.ask, 400),
        chapters: [
          ...new Set(
            (Array.isArray(row.chapters) ? row.chapters : []).filter(
              (id): id is string => typeof id === "string" && id !== "",
            ),
          ),
        ],
      }))
      .filter((row) => row.id && row.name),
    todos: rows(file.todos)
      .map((row) => ({
        id: text(row.id, 80),
        text: text(row.text, 1000),
        done: row.done === true,
        sceneId: text(row.sceneId, 80) || null,
      }))
      .filter((row) => row.id && row.text),
  };
}

export interface RevisionFlag {
  kind: "mark" | "note" | "continuity" | "empty" | "length" | "style";
  text: string;
  sceneId: string | null;
  /** Words on the page to go to. */
  find?: string;
}

export interface RevisionScene {
  id: string;
  title: string;
  body: string;
  notes: MarginNote[];
}

export interface RevisionChapter {
  id: string;
  title: string;
  words: number;
  scenes: RevisionScene[];
}

export interface RevisionRow extends Omit<RevisionChapter, "scenes"> {
  firstSceneId: string | null;
  flags: RevisionFlag[];
}

/** TK, TODO, and anything the writer left in square brackets. */
const MARK = /\[[^[\]\n]{2,160}\]|\b(?:TK(?:TK)*|TODO|FIXME)\b[^.!?\n]{0,60}/g;

/** Each chapter with what is still waiting in it. It only points. It never judges the prose. */
export function revisionRows(
  chapters: RevisionChapter[],
  continuity: { summary: string; sceneIds: string[] }[],
): RevisionRow[] {
  const plain = chapters.map((chapter) => chapter.scenes.map((scene) => plainProse(scene.body)));
  const styles = plain.map((scenes) => countStyle(scenes.join("\n")));
  const book = countStyle(plain.flat().join("\n"));
  const lengths = chapters
    .map((chapter) => chapter.words)
    .filter((words) => words > 0)
    .sort((a, b) => a - b);
  const middle = lengths[Math.floor(lengths.length / 2)] ?? 0;

  return chapters.map((chapter, index) => {
    const flags: RevisionFlag[] = [];
    chapter.scenes.forEach((scene, at) => {
      const page = plain[index]![at]!;
      if (!page.trim()) {
        flags.push({ kind: "empty", text: `${scene.title} is empty.`, sceneId: scene.id });
      }
      for (const match of page.matchAll(MARK)) {
        const found = match[0].trim();
        flags.push({ kind: "mark", text: found, sceneId: scene.id, find: found });
      }
      for (const note of scene.notes) {
        flags.push({
          kind: "note",
          text: note.body.trim() || `“${note.quote}”`,
          sceneId: scene.id,
          find: note.quote,
        });
      }
      for (const issue of continuity) {
        if (issue.sceneIds.at(-1) === scene.id) {
          flags.push({ kind: "continuity", text: issue.summary, sceneId: scene.id });
        }
      }
    });
    if (chapters.length > 2 && chapter.words > 0 && middle > 300) {
      const share = chapter.words / middle;
      if (share >= 2) {
        flags.push({
          kind: "length",
          text: `${share.toFixed(1)} times as long as your middle chapter.`,
          sceneId: null,
        });
      } else if (share <= 0.4) {
        flags.push({
          kind: "length",
          text: "Much shorter than your middle chapter.",
          sceneId: null,
        });
      }
    }
    if (chapters.length > 1) {
      const more = (label: string, pick: (counts: StyleCounts) => StyleHit[]) => {
        const here = styles[index]!;
        const hits = pick(here);
        const count = total(hits);
        const usual = total(pick(book)) / Math.max(1, book.words);
        if (count < 6 || count / Math.max(1, here.words) < usual * 1.6) return;
        const top = hits.slice(0, 3).map((hit) => `${hit.text} ${hit.count}`);
        flags.push({
          kind: "style",
          text: `More ${label} than the rest of the book: ${top.join(", ")}.`,
          sceneId: null,
        });
      };
      more("words like felt and saw", (counts) => counts.filterWords);
      more("-ly words", (counts) => counts.adverbs);
    }
    return {
      id: chapter.id,
      title: chapter.title,
      words: chapter.words,
      firstSceneId: chapter.scenes[0]?.id ?? null,
      flags,
    };
  });
}

function total(hits: StyleHit[]): number {
  return hits.reduce((sum, hit) => sum + hit.count, 0);
}

/** A book's chapters and scene ids, in reading order. */
export function chaptersOf(nodes: NodeMeta[], bookId: string) {
  const under = (parent: string, kind: string) =>
    nodes
      .filter((node) => node.kind === kind && node.parentId === parent)
      .sort((a, b) => a.order - b.order);
  return under(bookId, "chapter").map((chapter) => {
    const scenes = under(chapter.id, "scene");
    return {
      id: chapter.id,
      title: chapter.title,
      words: scenes.reduce((sum, scene) => sum + scene.wordCount, 0),
      scenes: scenes.map((scene) => ({ id: scene.id, title: scene.title })),
    };
  });
}
