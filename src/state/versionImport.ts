import { create } from "zustand";
import { docxToMarkdown, splitManuscript } from "@/data/importText";
import {
  chapterImportText,
  planVersion,
  updatePlan,
  versionLabel,
  type ChapterPlan,
  type ExistingChapter,
} from "@/data/reconcile";
import { childrenOf } from "@/data/tree";
import type { NodeMeta } from "@/data/types";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { flushEditor, holdEditor, releaseEditor } from "@/state/editorBridge";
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
  busy: boolean;
  error: string | null;
  /** Shown after applying, until the review is closed. */
  done: string | null;
  load: (target: VersionTarget, file: File) => Promise<void>;
  toggle: (key: string) => void;
  setAll: (value: boolean) => void;
  apply: () => Promise<void>;
  close: () => void;
}

async function fileText(file: File): Promise<string> {
  if (file.name.toLowerCase().endsWith(".docx")) {
    return docxToMarkdown(await file.arrayBuffer());
  }
  return file.text();
}

function scenesOf(nodes: NodeMeta[], chapterId: string): NodeMeta[] {
  return childrenOf(nodes, chapterId, "scene");
}

/** Which changes start ticked: every edit and new chapter. Nothing is trashed unless asked. */
export function defaultChoices(plans: ChapterPlan[]): Record<string, boolean> {
  const chosen: Record<string, boolean> = {};
  for (const plan of plans) chosen[plan.key] = plan.status === "changed" || plan.status === "new";
  return chosen;
}

export const useVersionImport = create<VersionImportState>((set, get) => ({
  target: null,
  fileName: "",
  plans: [],
  chosen: {},
  busy: false,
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
      busy: true,
      error: null,
      done: null,
    });
    try {
      const raw = await fileText(file);
      const imported = splitManuscript(raw);
      // The open scene's last keystrokes are on disk before anything is compared.
      await flushEditor();
      const client = await projectApi();
      const read = async (chapter: NodeMeta): Promise<ExistingChapter> => ({
        id: chapter.id,
        title: chapter.title,
        scenes: await Promise.all(
          scenesOf(opened.nodes, chapter.id).map(async (scene) => ({
            id: scene.id,
            title: scene.title,
            body: (await client.readScene(opened.path, scene.id)).body,
          })),
        ),
      });
      let plans: ChapterPlan[];
      if (target.kind === "chapter") {
        const chapter = opened.nodes.find((node) => node.id === target.id);
        if (!chapter) throw new Error("That chapter is no longer in the book.");
        plans = [updatePlan(await read(chapter), chapterImportText(imported, raw))];
      } else {
        if (!imported.length) throw new Error("There is no text in that file.");
        const chapters = await Promise.all(
          childrenOf(opened.nodes, target.id, "chapter").map(read),
        );
        plans = planVersion(chapters, imported);
      }
      set({ plans, chosen: defaultChoices(plans), busy: false });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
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
  async apply() {
    const { target, plans, chosen, fileName } = get();
    const project = useProject.getState();
    const opened = project.opened;
    if (!target || !opened) return;
    set({ busy: true, error: null });
    const label = versionLabel(fileName);
    const path = opened.path;
    const openId = project.scene?.id ?? null;
    let nodes = opened.nodes;
    const created: Record<string, string> = {};
    let updated = 0;
    let added = 0;
    let trashed = 0;
    try {
      const client = await projectApi();
      const writeNew = async (chapterId: string, body: string, title: string) => {
        // Named like the scenes the first import made: after their chapter.
        const scene = await client.createNode(path, chapterId, "scene", title);
        await client.writeScene(path, scene.id, body, countWords(body), null, [], scene);
        nodes = [...nodes, scene];
      };
      for (const plan of plans) {
        if (!chosen[plan.key] || plan.status !== "changed" || !plan.existingId) continue;
        for (const update of plan.scenes) {
          if (!update.changed) continue;
          const node = nodes.find((item) => item.id === update.sceneId);
          if (!node) continue;
          // Set once the scene has been rewritten; until then a failure must let the editor save again.
          let replaced = false;
          try {
            await holdEditor(update.sceneId);
            const current = await client.readScene(path, update.sceneId);
            const words = countWords(update.after);
            const scene = await client.replaceSceneText(
              path,
              update.sceneId,
              update.after,
              words,
              current.notes,
              node,
              label,
            );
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
        if (plan.body) await writeNew(plan.existingId, plan.body, plan.newTitle ?? plan.title);
        if (plan.newTitle) {
          const renamed = await client.renameNode(path, plan.existingId, plan.newTitle);
          nodes = nodes.map((item) => (item.id === renamed.id ? renamed : item));
        }
        updated += 1;
      }
      if (target.kind === "book") {
        const placeAfter = (key: string | null): string | null => {
          if (key === null) return null;
          if (!key.startsWith("new-")) return key;
          if (created[key]) return created[key]!;
          return placeAfter(plans.find((plan) => plan.key === key)?.afterId ?? null);
        };
        for (const plan of plans) {
          if (!chosen[plan.key] || plan.status !== "new") continue;
          const chapter = await client.createNode(path, target.id, "chapter", plan.title);
          nodes = [...nodes, chapter];
          created[plan.key] = chapter.id;
          await writeNew(chapter.id, plan.body, plan.title);
          const siblings = childrenOf(nodes, target.id)
            .map((item) => item.id)
            .filter((id) => id !== chapter.id);
          const after = placeAfter(plan.afterId);
          const at = after ? siblings.indexOf(after) + 1 : 0;
          siblings.splice(at, 0, chapter.id);
          nodes = await client.moveNode(path, chapter.id, target.id, siblings);
          added += 1;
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
      set({ busy: false, done: summary(updated, added, trashed, label) });
    } catch (error) {
      const latest = useProject.getState().opened;
      if (latest) useProject.setState({ opened: { ...latest, nodes } });
      set({ busy: false, error: errorMessage(error) });
    }
  },
  close() {
    set({ target: null, fileName: "", plans: [], chosen: {}, error: null, done: null });
  },
}));

function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function summary(updated: number, added: number, trashed: number, label: string): string {
  const parts: string[] = [];
  if (updated) parts.push(`updated ${count(updated, "chapter")}`);
  if (added) parts.push(`added ${count(added, "chapter")}`);
  if (trashed) parts.push(`moved ${count(trashed, "chapter")} to the trash`);
  if (!parts.length) return "Nothing was changed.";
  const text = parts.join(", ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}. The old text of each changed scene is kept as a snapshot named “${label}”.`;
}
