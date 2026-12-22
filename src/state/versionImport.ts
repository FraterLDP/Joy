import { create } from "zustand";
import { readEditedWord, type EditedWord } from "@/data/editedWord";
import { scenesIn } from "@/data/importTarget";
import { splitManuscript } from "@/data/importText";
import {
  chapterOrder,
  orderDiffers,
  chapterImportText,
  isMatterPage,
  placeComments,
  sceneTitlesToBreaks,
  planVersion,
  updatePlan,
  versionLabel,
  type ChapterPlan,
  type ExistingChapter,
  type PlacedComment,
} from "@/data/reconcile";
import { childrenOf } from "@/data/tree";
import type { MarginNote, NodeMeta } from "@/data/types";
import { joinPieces } from "@/data/versionEdits";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { flushEditor, holdEditor, releaseEditor } from "@/state/editorBridge";
import { measure } from "@/data/aiRecord";
import { record } from "@/state/aiRecord";
import { useProject } from "@/state/project";

/** The files a new version can come from. PDF loses paragraphs, so it is left out. */
export const VERSION_FILES = ".docx,.md,.markdown,.txt";

export interface VersionTarget {
  kind: "book" | "chapter";
  id: string;
  title: string;
}

interface VersionImportState {
  target: VersionTarget | null;
  fileName: string;
  plans: ChapterPlan[];
  /** Per plan key: take this change. For a missing chapter, move it to the trash. */
  chosen: Record<string, boolean>;
  comments: PlacedComment[];
  /** Single edits and comments the writer leaves out. */
  left: Record<string, boolean>;
  /** Who tracked changes in the file, when Word recorded it. */
  editors: string[];
  busy: boolean;
  /** The file has the book's own chapters in another order. */
  moved: boolean;
  /** Put them in the file's order when the changes are applied. */
  reorder: boolean;
  /** The chapter being written while changes are applied. */
  progress: string;
  error: string | null;
  /** Shown after applying, until the review is closed. */
  done: string | null;
  load: (target: VersionTarget, file: File) => Promise<void>;
  toggle: (key: string) => void;
  setAll: (value: boolean) => void;
  /** Takes or leaves some edits or comments. */
  leave: (ids: string[], value: boolean) => void;
  setReorder: (value: boolean) => void;
  apply: () => Promise<void>;
  close: () => void;
}

async function readVersion(file: File): Promise<EditedWord> {
  if (file.name.toLowerCase().endsWith(".docx")) return readEditedWord(await file.arrayBuffer());
  return { markdown: await file.text(), comments: [], changes: [] };
}

/** A comment as the margin note it becomes. */
function noteFrom(comment: PlacedComment): MarginNote {
  const when = Date.parse(comment.created);
  return {
    id: crypto.randomUUID(),
    quote: comment.quote,
    body: comment.author ? `${comment.author}: ${comment.text}` : comment.text,
    created: new Date(Number.isNaN(when) ? Date.now() : when).toISOString(),
  };
}

function scenesOf(nodes: NodeMeta[], chapterId: string): NodeMeta[] {
  return childrenOf(nodes, chapterId, "scene");
}

/**
 * Which changes start ticked: every edit and new chapter. Nothing is trashed unless asked, and
 * a title page or a copyright page that Publish added does not become a chapter. Neither does a
 * heading with no text under it.
 */
export function defaultChoices(plans: ChapterPlan[]): Record<string, boolean> {
  const chosen: Record<string, boolean> = {};
  for (const plan of plans)
    chosen[plan.key] =
      plan.status === "changed" ||
      (plan.status === "new" && Boolean(plan.body) && !isMatterPage(plan));
  return chosen;
}

/** New chapters beside their neighbours, with the book's own chapters left in the order they had. */
function placeNew(old: string[], plans: ChapterPlan[], created: Record<string, string>): string[] {
  const order = [...old];
  let before: string | null = null;
  for (const plan of plans) {
    if (plan.status === "missing") continue;
    const id = created[plan.key];
    if (id) order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
    before = plan.existingId ?? id ?? before;
  }
  return order;
}

export const useVersionImport = create<VersionImportState>((set, get) => ({
  target: null,
  fileName: "",
  plans: [],
  chosen: {},
  comments: [],
  left: {},
  editors: [],
  busy: false,
  moved: false,
  reorder: true,
  progress: "",
  error: null,
  done: null,
  async load(target, file) {
    const opened = useProject.getState().opened;
    if (!opened) return;
    set({
      target,
      fileName: file.name,
      plans: [],
      chosen: {},
      comments: [],
      left: {},
      editors: [],
      busy: true,
      moved: false,
      reorder: true,
      progress: "",
      error: null,
      done: null,
    });
    try {
      const version = await readVersion(file);
      // The open scene's last keystrokes are on disk before anything is compared.
      await flushEditor();
      const client = await projectApi();
      const read = async (chapter: NodeMeta): Promise<ExistingChapter> => ({
        id: chapter.id,
        title: chapter.title,
        scenes: await Promise.all(
          scenesOf(opened.nodes, chapter.id).map(async (scene) => {
            const { body, notes } = await client.readScene(opened.path, scene.id);
            // A note that went out in a file comes back as "You: the note" or as the note itself.
            return {
              id: scene.id,
              title: scene.title,
              body,
              notes: notes.map((note) => note.body),
            };
          }),
        ),
      });
      let plans: ChapterPlan[];
      let book: ExistingChapter[];
      if (target.kind === "chapter") {
        const chapter = opened.nodes.find((node) => node.id === target.id);
        if (!chapter) throw new Error("That chapter is no longer in the book.");
        book = [await read(chapter)];
        const raw = sceneTitlesToBreaks(version.markdown, book);
        const text = chapterImportText(splitManuscript(raw), raw);
        plans = [updatePlan(book[0]!, text, null, false, version.changes)];
      } else {
        book = await Promise.all(childrenOf(opened.nodes, target.id, "chapter").map(read));
        const imported = splitManuscript(sceneTitlesToBreaks(version.markdown, book));
        if (!imported.length) throw new Error("There is no text in that file.");
        plans = planVersion(book, imported, version.changes);
      }
      set({
        plans,
        chosen: defaultChoices(plans),
        moved:
          target.kind === "book" &&
          orderDiffers(
            book.map((chapter) => chapter.id),
            plans,
          ),
        comments: placeComments(version.comments, plans, book),
        editors: [...new Set(version.changes.map((change) => change.author).filter(Boolean))],
        busy: false,
      });
    } catch (error) {
      set({ busy: false, progress: "", error: errorMessage(error) });
    }
  },
  toggle(key) {
    set({ chosen: { ...get().chosen, [key]: !get().chosen[key] } });
  },
  setAll(value) {
    const chosen: Record<string, boolean> = {};
    for (const plan of get().plans) {
      // Accept all never trashes a chapter; that stays a choice made one at a time.
      chosen[plan.key] = plan.status === "missing" ? (get().chosen[plan.key] ?? false) : value;
    }
    set({ chosen });
  },
  setReorder(value) {
    set({ reorder: value });
  },
  leave(ids, value) {
    set({ left: { ...get().left, ...Object.fromEntries(ids.map((id) => [id, value])) } });
  },
  async apply() {
    const { target, plans, chosen, comments, left, fileName, moved, reorder } = get();
    const project = useProject.getState();
    const opened = project.opened;
    if (!target || !opened) return;
    set({ busy: true, error: null, progress: "" });
    const steps = plans.filter((plan) => chosen[plan.key] && plan.status !== "missing").length;
    let at = 0;
    const step = (title: string) => {
      at += 1;
      set({ progress: `${at} of ${steps}: ${title}` });
    };
    const label = versionLabel(fileName);
    const path = opened.path;
    const openId = project.scene?.id ?? null;
    let nodes = opened.nodes;
    const created: Record<string, string> = {};
    let updated = 0;
    let added = 0;
    let trashed = 0;
    let noted = 0;
    let brought = 0;
    const kept = comments.filter((comment) => !left[comment.id]);
    try {
      const client = await projectApi();
      const writeNew = async (chapterId: string, plan: ChapterPlan) => {
        const title = plan.newTitle ?? plan.title;
        const bodies = scenesIn({ title, body: plan.body, frontMatter: plan.frontMatter });
        for (const [index, body] of bodies.entries()) {
          const name = `Scene ${index + 1}`;
          const scene = await client.createNode(path, chapterId, "scene", name);
          const words = countWords(body);
          const notes = index
            ? []
            : kept.filter((comment) => comment.key === plan.key).map(noteFrom);
          noted += notes.length;
          await client.writeScene(path, scene.id, body, words, null, notes, scene);
          brought += words;
          nodes = [...nodes, { ...scene, wordCount: words }];
        }
      };
      for (const plan of plans) {
        if (plan.status === "missing" || !plan.existingId) continue;
        const taken = Boolean(chosen[plan.key]) && plan.status === "changed";
        let touched = false;
        if (taken) step(plan.title);
        for (const update of plan.scenes) {
          const edited =
            taken && update.pieces.some((piece) => piece.kind === "edit" && !left[piece.id]);
          const notes = kept.filter((comment) => comment.sceneId === update.sceneId);
          if (!edited && !notes.length) continue;
          const node = nodes.find((item) => item.id === update.sceneId);
          if (!node) continue;
          // Set once the scene has been rewritten; until then a failure must let the editor save again.
          let replaced = false;
          try {
            await holdEditor(update.sceneId);
            const current = await client.readScene(path, update.sceneId);
            const margin = [...current.notes, ...notes.map(noteFrom)];
            const body = edited ? joinPieces(update.pieces, (id) => !left[id]) : current.body;
            const words = countWords(body);
            let scene = { ...current, notes: margin };
            if (edited) {
              scene = await client.replaceSceneText(
                path,
                update.sceneId,
                body,
                words,
                margin,
                node,
                label,
              );
              touched = true;
              brought += measure(current.body, body).added;
            } else {
              const page = current.yjsBase64;
              await client.writeScene(path, update.sceneId, body, words, page, margin, node);
            }
            noted += notes.length;
            useProject.getState().sceneChanged(scene, words);
            replaced = true;
            nodes = nodes.map((item) =>
              item.id === update.sceneId ? { ...item, wordCount: words } : item,
            );
          } catch (error) {
            if (!replaced) releaseEditor(update.sceneId);
            throw error;
          }
        }
        if (!taken) continue;
        if (plan.body) await writeNew(plan.existingId, plan);
        if (plan.newTitle) {
          const renamed = await client.renameNode(path, plan.existingId, plan.newTitle);
          nodes = nodes.map((item) => (item.id === renamed.id ? renamed : item));
        }
        if (touched || plan.body || plan.newTitle) updated += 1;
      }
      let ordered = false;
      if (target.kind === "book") {
        for (const plan of plans) {
          if (!chosen[plan.key] || plan.status !== "new") continue;
          step(plan.title);
          const chapter = await client.createNode(path, target.id, "chapter", plan.title);
          nodes = [...nodes, chapter];
          created[plan.key] = chapter.id;
          await writeNew(chapter.id, plan);
          added += 1;
        }
        // One move puts every chapter in its place, however many were added.
        const have = childrenOf(nodes, target.id).map((item) => item.id);
        const fresh = new Set(Object.values(created));
        const old = have.filter((id) => !fresh.has(id));
        const wanted = reorder ? chapterOrder(old, plans, created) : placeNew(old, plans, created);
        if (wanted.some((id, i) => id !== have[i])) {
          nodes = await client.moveNode(path, wanted[0]!, target.id, wanted);
          ordered = reorder && moved;
        }
      }
      const latest = useProject.getState().opened;
      if (latest) useProject.setState({ opened: { ...latest, nodes } });
      for (const plan of plans) {
        if (!chosen[plan.key] || plan.status !== "missing" || !plan.existingId) continue;
        await useProject.getState().deleteNode(plan.existingId);
        trashed += 1;
      }
      const after = useProject.getState();
      if (
        openId &&
        after.scene?.id !== openId &&
        after.opened?.nodes.some((n) => n.id === openId)
      ) {
        await after.selectScene(openId);
      }
      if (brought) await record(path, { kind: "imported", words: brought });
      set({
        busy: false,
        done: summary(updated, added, trashed, label, noted, ordered),
        progress: "",
        moved: false,
      });
    } catch (error) {
      const latest = useProject.getState().opened;
      if (latest) useProject.setState({ opened: { ...latest, nodes } });
      set({ busy: false, progress: "", error: errorMessage(error) });
    }
  },
  close() {
    set({
      moved: false,
      reorder: true,
      progress: "",
      target: null,
      fileName: "",
      plans: [],
      chosen: {},
      comments: [],
      left: {},
      editors: [],
      error: null,
      done: null,
    });
  },
}));

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function summary(
  updated: number,
  added: number,
  trashed: number,
  label: string,
  noted = 0,
  ordered = false,
): string {
  const parts: string[] = [];
  if (updated) parts.push(`updated ${count(updated, "chapter")}`);
  if (added) parts.push(`added ${count(added, "chapter")}`);
  if (trashed) parts.push(`moved ${count(trashed, "chapter")} to the trash`);
  if (noted) parts.push(`added ${count(noted, "margin note")}`);
  if (ordered) parts.push("put the chapters in the file's order");
  if (!parts.length) return "Nothing was changed.";
  const text = parts.join(", ");
  const said = `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
  if (!updated) return said;
  return `${said} The old text of each changed scene is kept as a snapshot named “${label}”.`;
}
