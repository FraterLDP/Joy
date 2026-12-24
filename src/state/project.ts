import { formOf, type FormId, type WritingForm } from "@/data/forms";
import type { ExportFormat } from "@/data/exportBook";
import { create } from "zustand";
import { normalizeDictionary } from "@/data/proofread";
import { normalizeName, proposalsFromReading } from "@/data/canonFill";
import { readManuscript } from "@/data/extract";
import {
  addImportedChapters,
  lostPicturesNote,
  mergeNodes,
  type ImportTarget,
} from "@/data/importTarget";
import type { ImportedChapter } from "@/data/importText";
import type { PlotBoard } from "@/data/plot";
import type { ScrivenerProject } from "@/data/scrivener";
import { sessionDelta, countWords } from "@/data/words";
import { emptyHistory, recordWords, todayKey, type WritingHistory } from "@/data/history";
import type {
  Features,
  Manifest,
  ProjectAi,
  MarginNote,
  NodeMeta,
  OpenedProject,
  RecentProject,
  SceneContent,
  SearchHit,
  SpellingVariety,
} from "@/data/types";
import type { TrashItem } from "@/data/trash";
import { answered } from "@/lib/answered";
import { errorMessage } from "@/lib/message";
import { flushEditor, holdEditor, readSceneSplit, releaseEditor } from "@/state/editorBridge";
import { projectApi, type ProjectApi } from "@/persistence/api";
import {
  assignNotes,
  combineNotes,
  copyNotes,
  copyTitle,
  mergeBodies,
  nextSibling,
  orderAfter,
} from "@/data/structure";
import { useWorld } from "@/state/world";

interface ProjectState {
  opened: OpenedProject | null;
  recent: RecentProject[];
  scene: SceneContent | null;
  error: string | null;
  busy: boolean;
  saveState: "saved" | "saving" | "dirty";
  baselines: Record<string, number>;
  liveWords: number;
  hits: SearchHit[];
  history: WritingHistory;
  trash: TrashItem[];
  compare: { id: string; label: string; body: string } | null;
  /** Bumped when the open scene's text was replaced from outside the editor, so it reloads. */
  sceneEpoch: number;
  /** A chapter open as one document. Null when a single scene is open. */
  editingChapterId: string | null;
  editChapter: (id: string | null) => Promise<void>;
  /** Shows a scene whose text or notes changed outside the editor, and updates its word count. */
  sceneChanged: (scene: SceneContent, words: number) => void;
  /** Puts nodes created or moved outside the binder (an accepted new scene) into the tree. */
  setNodes: (nodes: NodeMeta[]) => void;
  loadRecent: () => Promise<void>;
  /** With a manuscript, the book is filled before it opens, and opens at its first page. */
  createProject: (
    name: string,
    manuscript?: NewManuscript,
    folder?: string,
    form?: FormId,
  ) => Promise<void>;
  updateForm: (form: FormId) => Promise<void>;
  /** Adds chapters to a book and makes their first scene the open one. */
  importChapters: (target: ImportTarget, chapters: ImportedChapter[]) => Promise<boolean>;
  openProject: (path?: string) => Promise<void>;
  selectScene: (id: string) => Promise<void>;
  markDirty: () => void;
  setLiveWords: (words: number) => void;
  saveScene: (
    id: string,
    body: string,
    words: number,
    yjsBase64: string | null,
    notes: MarginNote[],
    /** The bodies the editor believes are on disk. */
    known?: string[],
  ) => Promise<boolean>;
  /** Keeps the text Joy had for a scene whose file was changed outside Joy. */
  keepVersion: (sceneId: string, body: string) => Promise<boolean>;
  createNode: (parentId: string | null, kind: string, title: string) => Promise<void>;
  renameNode: (id: string, title: string) => Promise<void>;
  moveNode: (id: string, parentId: string | null, orderedIds: string[]) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  restoreTrash: (trashId: string) => Promise<void>;
  restoreAllTrash: () => Promise<void>;
  splitScene: (id: string) => Promise<void>;
  mergeScene: (id: string) => Promise<void>;
  duplicateNode: (id: string) => Promise<void>;
  updateFeatures: (features: Features) => Promise<void>;
  updateAi: (ai: ProjectAi) => Promise<void>;
  ignoreWord: (word: string) => Promise<void>;
  unignoreWord: (word: string) => Promise<void>;
  updateSpelling: (spelling: SpellingVariety) => Promise<void>;
  updateGoal: (words: number) => Promise<void>;
  updateBookGoal: (
    bookId: string,
    target: number,
    deadline: string,
    off?: number[],
  ) => Promise<void>;
  renameProject: (name: string) => Promise<void>;
  search: (query: string) => Promise<void>;
  clearSearch: () => void;
  rebuildIndex: () => Promise<void>;
  takeSnapshot: (label: string) => Promise<void>;
  snapshotChapter: () => Promise<void>;
  snapshotProject: () => Promise<void>;
  removeSnapshot: (snapshotId: string) => Promise<void>;
  openCompare: (snapshotId: string) => Promise<void>;
  closeCompare: () => void;
  restoreSnapshot: (snapshotId: string) => Promise<void>;
  backup: () => Promise<void>;
  /** Opens a backup as a second project. Without a path, asks for the file. */
  restoreBackup: (zipPath?: string) => Promise<void>;
  dismissNotice: (notice: string) => void;
  /** Saves the open scene, then returns to the welcome screen. The folder stays on disk. */
  closeProject: () => Promise<void>;
  exportBook: (
    bookId: string,
    format: ExportFormat,
    options?: import("@/data/exportBook").ManuscriptOptions,
    /** Only this chapter, counted from 0: one story of a collection. */
    only?: number,
  ) => Promise<boolean>;
}

const savesRunning = new Set<Promise<boolean>>();

/** Waits for scene saves that already started, such as the one made when a scene is left. */
export async function settleSaves(): Promise<void> {
  while (savesRunning.size > 0) await Promise.all(savesRunning);
}

async function api(): Promise<ProjectApi> {
  return projectApi();
}

function withSceneBaseline(
  baselines: Record<string, number>,
  scene: SceneContent,
  nodes: NodeMeta[],
) {
  if (baselines[scene.id] !== undefined) return baselines;
  const words = nodes.find((node) => node.id === scene.id)?.wordCount ?? 0;
  return { ...baselines, [scene.id]: words };
}

export const useProject = create<ProjectState>((set, get) => ({
  opened: null,
  recent: [],
  scene: null,
  error: null,
  busy: false,
  saveState: "saved",
  baselines: {},
  liveWords: 0,
  hits: [],
  trash: [],
  compare: null,
  sceneEpoch: 0,
  editingChapterId: null,
  history: emptyHistory(),
  sceneChanged(scene, words) {
    const opened = get().opened;
    if (!opened) return;
    const nodes = opened.nodes.map((item) =>
      item.id === scene.id ? { ...item, wordCount: words } : item,
    );
    const open = get().scene?.id === scene.id;
    set({
      opened: { ...opened, nodes },
      ...(open ? { scene, sceneEpoch: get().sceneEpoch + 1, liveWords: words, compare: null } : {}),
    });
    const world = useWorld.getState();
    if (world.path === opened.path) {
      const title = nodes.find((item) => item.id === scene.id)?.title ?? "";
      const prose = world.prose.some((item) => item.id === scene.id)
        ? world.prose.map((item) => (item.id === scene.id ? { ...item, body: scene.body } : item))
        : [...world.prose, { id: scene.id, title, kind: "scene", body: scene.body }];
      useWorld.setState({ prose });
    }
  },
  setNodes(nodes) {
    const opened = get().opened;
    if (opened) set({ opened: { ...opened, nodes } });
  },
  async loadRecent() {
    try {
      const client = await api();
      set({ recent: await answered(() => client.recent()) });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async createProject(name, manuscript, folder, form = "novel") {
    set({ busy: true, error: null });
    try {
      const client = await api();
      const parent = folder ?? (await client.pickDirectory());
      if (!parent) {
        set({ busy: false });
        return;
      }
      let created = await client.createProject(parent, name);
      if (form !== "novel") created = await shapeProject(client, created, formOf(form));
      let failure: string | null = null;
      if (manuscript) {
        try {
          const filled = await fillNewProject(client, created, manuscript);
          created = filled.project;
          failure = lostPicturesNote(filled.lostPictures);
        } catch (error) {
          // The folder is there and may hold some of the book, so it still opens.
          failure = `The import stopped early. ${errorMessage(error)}`;
          created = await client.openProject(created.path);
        }
      }
      const opened = created;
      const scene = opened.lastSceneId
        ? await client.readScene(opened.path, opened.lastSceneId)
        : null;
      set({
        opened,
        scene,
        baselines: scene ? withSceneBaseline({}, scene, opened.nodes) : {},
        liveWords: scene ? (opened.nodes.find((node) => node.id === scene.id)?.wordCount ?? 0) : 0,
        compare: null,
        editingChapterId: null,
        hits: [],
        trash: [],
        history: emptyHistory(),
        recent: await client.recent(),
        busy: false,
        error: failure,
      });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  async importChapters(target, chapters) {
    const opened = get().opened;
    if (!opened) return false;
    set({ busy: true, error: null });
    await flushEditor();
    const client = await api();
    try {
      const { storePicture } = await import("@/state/pictures");
      const added = await addImportedChapters(
        client,
        opened.path,
        target,
        chapters,
        opened.nodes,
        (file) => storePicture(client, opened.path, file),
      );
      const nodes = mergeNodes(opened.nodes, added.nodes);
      await recordImport(opened.path, added.nodes);
      const scene = added.firstSceneId
        ? await client.readScene(opened.path, added.firstSceneId)
        : get().scene;
      if (scene) await client.updateProject(opened.path, { lastSceneId: scene.id });
      // Imported words were not written in this sitting, so they start the count again.
      const { [scene?.id ?? ""]: _imported, ...baselines } = get().baselines;
      void _imported;
      set({
        opened: { ...opened, nodes, lastSceneId: scene?.id ?? opened.lastSceneId },
        scene,
        sceneEpoch: get().sceneEpoch + 1,
        editingChapterId: null,
        compare: null,
        baselines: scene ? withSceneBaseline(baselines, scene, nodes) : baselines,
        liveWords: nodes.find((node) => node.id === scene?.id)?.wordCount ?? 0,
        busy: false,
        error: lostPicturesNote(added.lostPictures),
      });
      await refreshDesks(opened.path);
      return true;
    } catch (error) {
      const saved = await client.openProject(opened.path).catch(() => null);
      set({
        busy: false,
        error: `The import stopped early. ${errorMessage(error)}`,
        ...(saved ? { opened: { ...opened, nodes: saved.nodes } } : {}),
      });
      return false;
    }
  },
  async openProject(path) {
    set({ busy: true, error: null });
    try {
      const client = await api();
      const target = path ?? (await client.pickDirectory());
      if (!target) {
        set({ busy: false });
        return;
      }
      const opened = await client.openProject(target);
      const sceneId =
        opened.lastSceneId ?? opened.nodes.find((node) => node.kind === "scene")?.id ?? null;
      const scene = sceneId ? await client.readScene(opened.path, sceneId) : null;
      const trash = await client.listTrash(opened.path).catch(() => []);
      const history = await client.loadHistory(opened.path).catch(() => emptyHistory());
      set({
        opened,
        scene,
        baselines: scene ? withSceneBaseline({}, scene, opened.nodes) : {},
        liveWords: scene ? (opened.nodes.find((node) => node.id === scene.id)?.wordCount ?? 0) : 0,
        compare: null,
        editingChapterId: null,
        hits: [],
        trash,
        history,
        recent: await client.recent(),
        busy: false,
      });
      if (path) {
        const { useUi } = await import("@/state/ui");
        useUi.getState().showOpening();
      }
      void client.runAutoBackup(opened.path, "open").catch((error: unknown) => {
        set({ error: errorMessage(error) });
      });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  async editChapter(id) {
    await flushEditor();
    const { opened, scene, editingChapterId } = get();
    if (id !== null || editingChapterId === null || !opened || !scene) {
      set({ editingChapterId: id, compare: null, error: null });
      return;
    }
    // The chapter page may have rewritten this scene on disk, so the copy in memory is not shown again.
    try {
      const fresh = await (await api()).readScene(opened.path, scene.id);
      if (get().opened?.path !== opened.path || get().scene?.id !== scene.id) return;
      set({
        scene: fresh,
        liveWords: countWords(fresh.body),
        editingChapterId: null,
        compare: null,
        error: null,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async selectScene(id) {
    const opened = get().opened;
    if (!opened || (get().scene?.id === id && get().editingChapterId === null)) return;
    set({ busy: true, error: null, compare: null, editingChapterId: null });
    try {
      const client = await api();
      const scene = await client.readScene(opened.path, id);
      const next = { ...opened, lastSceneId: id };
      set({
        opened: next,
        scene,
        baselines: withSceneBaseline(get().baselines, scene, opened.nodes),
        liveWords: opened.nodes.find((node) => node.id === id)?.wordCount ?? 0,
        busy: false,
      });
      await client.updateProject(opened.path, { lastSceneId: id });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  markDirty() {
    set({ saveState: "dirty" });
  },
  setLiveWords(words) {
    set({ liveWords: words });
  },
  saveScene(id, body, words, yjsBase64, notes, known) {
    const saving = writeOpenScene(set, get, id, body, words, yjsBase64, notes, known);
    savesRunning.add(saving);
    void saving.finally(() => savesRunning.delete(saving));
    return saving;
  },
  async keepVersion(sceneId, body) {
    const opened = get().opened;
    if (!opened) return false;
    try {
      const meta = await (
        await api()
      ).snapshotText(opened.path, sceneId, body, "Before a change outside Joy");
      const scene = get().scene;
      set({
        scene: scene?.id === sceneId ? { ...scene, snapshots: [meta, ...scene.snapshots] } : scene,
        error:
          "This scene's file was changed outside Joy. The page shows the changed text. Joy's earlier text is in Versions.",
      });
      return true;
    } catch (error) {
      set({ saveState: "dirty", error: errorMessage(error) });
      return false;
    }
  },
  async createNode(parentId, kind, title) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const created = await client.createNode(opened.path, parentId, kind, title);
      const nodes = [...opened.nodes, created];
      set({ opened: { ...opened, nodes }, error: null });
      if (kind === "scene") await get().selectScene(created.id);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async renameNode(id, title) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const renamed = await client.renameNode(opened.path, id, title);
      const nodes = opened.nodes.map((item) => (item.id === id ? renamed : item));
      set({ opened: { ...opened, nodes }, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async moveNode(id, parentId, orderedIds) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const nodes = await client.moveNode(opened.path, id, parentId, orderedIds);
      set({ opened: { ...opened, nodes }, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async deleteNode(id) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const nodes = await client.deleteNode(opened.path, id);
      const sceneGone =
        get().scene?.id === id || !nodes.some((node) => node.id === get().scene?.id);
      let scene = sceneGone ? null : get().scene;
      const nextId = sceneGone ? (nodes.find((node) => node.kind === "scene")?.id ?? null) : null;
      if (nextId) scene = await client.readScene(opened.path, nextId);
      const trash = await client.listTrash(opened.path).catch(() => get().trash);
      set({
        opened: { ...opened, nodes, lastSceneId: scene?.id ?? null },
        scene,
        trash,
        compare: null,
        error: null,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async restoreTrash(trashId) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const nodes = await client.restoreTrash(opened.path, trashId);
      const trash = await client.listTrash(opened.path);
      set({ opened: { ...opened, nodes }, trash, error: null });
      await refreshDesks(opened.path);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async restoreAllTrash() {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const nodes = await client.restoreAllTrash(opened.path);
      const trash = await client.listTrash(opened.path);
      set({ opened: { ...opened, nodes }, trash, error: null });
      await refreshDesks(opened.path);
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async splitScene(id) {
    const opened = get().opened;
    if (!opened) return;
    const split = readSceneSplit();
    if (!split || split.sceneId !== id || !split.head.trim() || !split.tail.trim()) {
      set({ error: "Open this scene and place the cursor where it should split." });
      return;
    }
    const node = opened.nodes.find((item) => item.id === id);
    if (!node || node.kind !== "scene") return;
    // Set once the scene has been rewritten; until then a failure must let the editor save again.
    let replaced = false;
    try {
      await holdEditor(id);
      const client = await api();
      const current = await client.readScene(opened.path, id);
      const parts = assignNotes(current.notes, split.head, split.tail);
      const scene = await client.replaceSceneText(
        opened.path,
        id,
        split.head,
        countWords(split.head),
        parts.head,
        node,
        "Before the split",
      );
      get().sceneChanged(scene, countWords(split.head));
      replaced = true;
      const created = await client.createNode(
        opened.path,
        node.parentId,
        "scene",
        `${node.title} continued`,
      );
      await client.writeScene(
        opened.path,
        created.id,
        split.tail,
        countWords(split.tail),
        null,
        parts.tail,
        created,
      );
      const order = orderAfter(opened.nodes, id, created.id);
      const nodes = order
        ? await client.moveNode(opened.path, created.id, node.parentId, order)
        : (await client.openProject(opened.path)).nodes;
      const latest = get().opened;
      if (!latest) return;
      set({ opened: { ...latest, nodes }, error: null });
    } catch (error) {
      if (!replaced) releaseEditor(id);
      set({ error: errorMessage(error) });
    }
  },
  async mergeScene(id) {
    const opened = get().opened;
    if (!opened) return;
    const next = nextSibling(opened.nodes, id);
    const node = opened.nodes.find((item) => item.id === id);
    if (!node || node.kind !== "scene" || !next || next.kind !== "scene") {
      set({ error: "This scene has no next scene." });
      return;
    }
    // Set once the scene has been rewritten; until then a failure must let the editor save again.
    let replaced = false;
    try {
      await holdEditor(id);
      const client = await api();
      const current = await client.readScene(opened.path, id);
      const following = await client.readScene(opened.path, next.id);
      const merged = {
        body: mergeBodies(current.body, following.body),
        notes: combineNotes(current.notes, following.notes),
      };
      const scene = await client.replaceSceneText(
        opened.path,
        id,
        merged.body,
        countWords(merged.body),
        merged.notes,
        node,
        `Before merging with ${next.title}`,
      );
      get().sceneChanged(scene, countWords(merged.body));
      replaced = true;
      const nodes = await client.deleteNode(opened.path, next.id);
      const latest = get().opened;
      if (!latest) return;
      set({
        opened: { ...latest, nodes },
        scene: get().scene?.id === id ? scene : get().scene,
        error: null,
      });
    } catch (error) {
      if (!replaced) releaseEditor(id);
      set({ error: errorMessage(error) });
    }
  },
  async duplicateNode(id) {
    const opened = get().opened;
    if (!opened) return;
    const node = opened.nodes.find((item) => item.id === id);
    if (!node || (node.kind !== "scene" && node.kind !== "chapter")) return;
    try {
      const client = await api();
      const created = await client.createNode(
        opened.path,
        node.parentId,
        node.kind,
        copyTitle(node.title),
      );
      if (node.kind === "scene") {
        const current = await client.readScene(opened.path, id);
        await client.writeScene(
          opened.path,
          created.id,
          current.body,
          countWords(current.body),
          null,
          copyNotes(current.notes),
          created,
        );
      } else {
        const scenes = opened.nodes
          .filter((item) => item.kind === "scene" && item.parentId === id)
          .sort((a, b) => a.order - b.order);
        for (const sceneNode of scenes) {
          const current = await client.readScene(opened.path, sceneNode.id);
          const copy = await client.createNode(opened.path, created.id, "scene", sceneNode.title);
          await client.writeScene(
            opened.path,
            copy.id,
            current.body,
            countWords(current.body),
            null,
            copyNotes(current.notes),
            copy,
          );
        }
      }
      const order = orderAfter(opened.nodes, id, created.id);
      const nodes = order
        ? await client.moveNode(opened.path, created.id, node.parentId, order)
        : (await client.openProject(opened.path)).nodes;
      const latest = get().opened;
      if (!latest) return;
      set({ opened: { ...latest, nodes }, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async updateFeatures(features) {
    await patchManifest(set, get, { features });
  },
  async updateAi(ai) {
    await patchManifest(set, get, { ai });
  },
  async ignoreWord(word) {
    const current = get().opened?.manifest.dictionary ?? [];
    const next = normalizeDictionary([...current, word]);
    if (next.length === current.length) return;
    await patchManifest(set, get, { dictionary: next });
  },
  async updateForm(form) {
    await patchManifest(set, get, { form });
  },
  async updateSpelling(spelling) {
    await patchManifest(set, get, { spelling });
  },
  async unignoreWord(word) {
    const current = get().opened?.manifest.dictionary ?? [];
    const target = word.trim().replace(/['’]/g, "'").toLowerCase();
    const next = current.filter(
      (item) => item.trim().replace(/['’]/g, "'").toLowerCase() !== target,
    );
    if (next.length === current.length) return;
    await patchManifest(set, get, { dictionary: next });
  },
  async updateGoal(words) {
    await patchManifest(set, get, { sessionGoalWords: words });
  },
  async updateBookGoal(bookId, target, deadline, off) {
    const opened = get().opened;
    if (!opened) return;
    const history = {
      ...get().history,
      books: {
        ...get().history.books,
        [bookId]: {
          target: Math.min(5_000_000, Math.max(0, Math.round(target) || 0)),
          deadline: deadline.trim(),
          off: off ?? get().history.books[bookId]?.off ?? [],
        },
      },
    };
    try {
      const saved = await (await api()).writeHistory(opened.path, history);
      set({ history: saved, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async renameProject(name) {
    await patchManifest(set, get, { name });
  },
  async search(query) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const hits = await (await api()).search(opened.path, query);
      set({ hits, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  clearSearch() {
    set({ hits: [] });
  },
  async rebuildIndex() {
    const opened = get().opened;
    if (!opened) return;
    set({ busy: true, error: null });
    try {
      await (await api()).rebuildIndex(opened.path);
      set({ busy: false });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  async takeSnapshot(label) {
    const { opened, scene } = get();
    if (!opened || !scene) return;
    try {
      const meta = await (await api()).takeSnapshot(opened.path, scene.id, label);
      set({ scene: { ...scene, snapshots: [meta, ...scene.snapshots] }, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async snapshotChapter() {
    const { opened, scene } = get();
    const chapterId = opened?.nodes.find((node) => node.id === scene?.id)?.parentId;
    if (!opened || !scene || !chapterId) return;
    try {
      await (await api()).snapshotChapter(opened.path, chapterId, "Chapter");
      const fresh = await (await api()).readScene(opened.path, scene.id);
      set({ scene: fresh, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async snapshotProject() {
    const { opened, scene } = get();
    if (!opened || !scene) return;
    try {
      await (await api()).snapshotProject(opened.path, "Project");
      const fresh = await (await api()).readScene(opened.path, scene.id);
      set({ scene: fresh, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async removeSnapshot(snapshotId) {
    const { opened, scene } = get();
    if (!opened || !scene) return;
    try {
      await (await api()).deleteSnapshot(opened.path, snapshotId);
      set({
        scene: { ...scene, snapshots: scene.snapshots.filter((item) => item.id !== snapshotId) },
        compare: get().compare?.id === snapshotId ? null : get().compare,
        error: null,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async openCompare(snapshotId) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const snapshot = await (await api()).readSnapshot(opened.path, snapshotId);
      set({
        compare: { id: snapshot.meta.id, label: snapshot.meta.label, body: snapshot.body },
        error: null,
      });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  closeCompare() {
    set({ compare: null });
  },
  async restoreSnapshot(snapshotId) {
    const { opened, scene } = get();
    if (!opened || !scene) return;
    try {
      const restored = await (await api()).restoreSnapshot(opened.path, scene.id, snapshotId);
      set({ scene: restored, compare: null, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async backup() {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const dest = await client.pickSave(`${opened.manifest.name}.zip`);
      if (!dest) return;
      await client.backup(opened.path, dest);
      set({ error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async restoreBackup(zipPath) {
    try {
      const client = await api();
      const zip = zipPath ?? (await client.pickBackup());
      if (!zip) return;
      const parent = await client.pickDirectory();
      if (!parent) return;
      set({ busy: true, error: null });
      const path = await client.restoreBackup(zip, parent);
      if (get().opened) await get().closeProject();
      if (get().opened) return;
      await get().openProject(path);
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  dismissNotice(notice) {
    const opened = get().opened;
    if (!opened) return;
    set({
      opened: { ...opened, notices: opened.notices?.filter((item) => item !== notice) },
    });
  },
  async closeProject() {
    const closing = get().opened;
    if (!closing) return;
    set({ busy: true, error: null });
    try {
      const { flushEditor } = await import("@/state/editorBridge");
      await flushEditor();
      await settleSaves();
      const { useSlate } = await import("@/state/slate");
      await useSlate.getState().flush();
      // The book is saved. A backup folder that is missing must not keep the project open.
      await (await api()).runAutoBackup(closing.path, "close").catch(() => null);
      useSlate.getState().clear();
      const { useUi } = await import("@/state/ui");
      useUi.setState({
        focus: null,
        opening: false,
        report: null,
        capture: null,
        section: "composition",
      });
      useWorld.getState().clear();
      const { useLibrary } = await import("@/state/library");
      useLibrary.getState().clear();
      const { useSuggestions } = await import("@/state/suggestions");
      useSuggestions.getState().clear();
      const { useCanonFill } = await import("@/state/canonFill");
      useCanonFill.getState().reset(null);
      const { usePlotFill } = await import("@/state/plotFill");
      usePlotFill.getState().reset(null);
      set({
        opened: null,
        scene: null,
        baselines: {},
        liveWords: 0,
        hits: [],
        compare: null,
        editingChapterId: null,
        saveState: "saved",
        busy: false,
        error: null,
      });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  async exportBook(bookId, format, options, only) {
    const opened = get().opened;
    if (!opened) return false;
    try {
      const client = await api();
      const { readWholeBook } = await import("@/state/pictures");
      const whole = await readWholeBook(opened.path, bookId);
      const { onlyChapter } = await import("@/data/exportBook");
      const book = only === undefined ? whole : onlyChapter(whole, only);
      const {
        bookToDocx,
        bookToEpub,
        bookToMarkdown,
        bookToPdf,
        defaultManuscript,
        exportFileName,
      } = await import("@/data/exportBook");
      const chosen = options ?? defaultManuscript;
      const script = formOf(opened.manifest.form).id === "script";
      const { scriptFile } = await import("@/data/scriptPdf");
      const bytes = script
        ? await scriptFile(book, format, chosen)
        : format === "md"
          ? new TextEncoder().encode(bookToMarkdown(book, chosen))
          : format === "docx"
            ? await bookToDocx(book, chosen)
            : format === "epub"
              ? bookToEpub(book, chosen)
              : await bookToPdf(book, chosen);
      const dest = await client.pickSave(exportFileName(book.title, format));
      if (!dest) return false;
      await client.writeExportFile(dest, bytes);
      set({ error: null });
      return true;
    } catch (error) {
      set({ error: errorMessage(error) });
      return false;
    }
  },
}));

/** A book to start a project with, and what came along with it from another program. */
export interface NewManuscript extends Partial<Pick<ScrivenerProject, "library" | "entries">> {
  title: string;
  chapters: ImportedChapter[];
  /** Makes the plot board once the chapters and scenes have their places. */
  board?: (nodes: NodeMeta[]) => PlotBoard;
}

/** Words from another file were not written here, and the project's record says so. */
async function recordImport(path: string, nodes: NodeMeta[]) {
  const words = nodes.reduce((sum, node) => sum + (node.kind === "scene" ? node.wordCount : 0), 0);
  const { record } = await import("@/state/aiRecord");
  if (words) await record(path, { kind: "imported", words });
}

/** Puts a manuscript into a new project, and leaves the names it found for World to review. */
/** Gives a new project its kind: the names of its first parts, and the desks it starts with. */
async function shapeProject(
  client: ProjectApi,
  created: OpenedProject,
  form: WritingForm,
): Promise<OpenedProject> {
  const features = { ...created.manifest.features };
  for (const key of form.off) Object.assign(features, { [key]: false });
  await client.updateProject(created.path, { form: form.id, features });
  for (const node of created.nodes) {
    // A script goes out under its own name, so it takes the project's.
    const title =
      node.kind === "book" && form.id === "script"
        ? created.manifest.name
        : node.kind === "book" || node.kind === "chapter" || node.kind === "scene"
          ? `${form[node.kind]} 1`
          : node.title;
    if (title !== node.title) await client.renameNode(created.path, node.id, title);
  }
  return client.openProject(created.path);
}

async function fillNewProject(
  client: ProjectApi,
  created: OpenedProject,
  manuscript: NewManuscript,
): Promise<{ project: OpenedProject; lostPictures: number }> {
  const book = created.nodes.find((node) => node.kind === "book");
  if (!book) return { project: created, lostPictures: 0 };
  const { storePicture } = await import("@/state/pictures");
  const renamed = await client.renameNode(created.path, book.id, manuscript.title);
  const added = await addImportedChapters(
    client,
    created.path,
    { kind: "book", bookId: book.id },
    manuscript.chapters,
    created.nodes,
    (file) => storePicture(client, created.path, file),
  );
  if (added.firstSceneId) {
    await client.updateProject(created.path, { lastSceneId: added.firstSceneId });
  }
  await recordImport(created.path, added.nodes);
  const reading = readManuscript(manuscript.chapters.filter((chapter) => !chapter.frontMatter));
  for (const doc of manuscript.library ?? []) await client.createLibraryDoc(created.path, doc);
  if (manuscript.board) await client.writeBoard(created.path, manuscript.board(added.nodes));
  const known = new Set<string>();
  for (const { entryType, title, body } of manuscript.entries ?? []) {
    const now = new Date().toISOString();
    known.add(normalizeName(title));
    await client.writeEntry(created.path, {
      id: crypto.randomUUID(),
      entryType,
      title,
      aliases: [],
      tags: [],
      secret: false,
      spoilerLevel: 0,
      fields: [],
      progressions: [],
      links: [],
      body,
      created: now,
      updated: now,
    });
  }
  await client.writeReview(created.path, "canon", {
    proposals: proposalsFromReading(reading, []).filter((item) => !known.has(item.key)),
    links: reading.links,
  });
  return {
    project: {
      ...created,
      nodes: mergeNodes(created.nodes, [renamed, ...added.nodes]),
      lastSceneId: added.firstSceneId ?? created.lastSceneId,
    },
    lostPictures: added.lostPictures,
  };
}

async function writeOpenScene(
  set: (partial: Partial<ProjectState>) => void,
  get: () => ProjectState,
  id: string,
  body: string,
  words: number,
  yjsBase64: string | null,
  notes: MarginNote[],
  known?: string[],
): Promise<boolean> {
  const opened = get().opened;
  const node = opened?.nodes.find((item) => item.id === id);
  if (!opened || !node) return false;
  set({ saveState: "saving" });
  try {
    const client = await api();
    const title = get().opened?.nodes.find((item) => item.id === id)?.title ?? node.title;
    const kept = await client.writeScene(
      opened.path,
      id,
      body,
      words,
      yjsBase64,
      notes,
      { ...node, title },
      known,
    );
    const current = get().opened ?? opened;
    const nodes = current.nodes.map((item) =>
      item.id === id ? { ...item, wordCount: words } : item,
    );
    const scene = get().scene;
    set({
      opened: { ...current, nodes },
      scene:
        scene?.id === id
          ? {
              ...scene,
              body,
              yjsBase64,
              notes,
              snapshots: kept ? [kept, ...scene.snapshots] : scene.snapshots,
            }
          : scene,
      saveState: "saved",
      ...(kept
        ? {
            error:
              "This scene's file was changed outside Joy while it was open. That text is in Versions, as Changed outside Joy.",
          }
        : {}),
    });
    const delta = words - node.wordCount;
    if (delta !== 0) {
      const history = recordWords(get().history, todayKey(), delta);
      set({ history });
      void client.writeHistory(opened.path, history).catch(() => undefined);
    }
    const world = useWorld.getState();
    if (world.path === opened.path) {
      const title = get().opened?.nodes.find((item) => item.id === id)?.title ?? node.title;
      const prose = world.prose.some((item) => item.id === id)
        ? world.prose.map((item) => (item.id === id ? { ...item, title, body } : item))
        : [...world.prose, { id, title, kind: "scene", body }];
      useWorld.setState({ prose });
    }
    return true;
  } catch (error) {
    set({ saveState: "dirty", error: errorMessage(error) });
    return false;
  }
}

async function patchManifest(
  set: (partial: Partial<ProjectState>) => void,
  get: () => ProjectState,
  update: {
    features?: Features;
    sessionGoalWords?: number;
    name?: string;
    ai?: ProjectAi;
    dictionary?: string[];
    spelling?: SpellingVariety;
    form?: string;
  },
) {
  const opened = get().opened;
  if (!opened) return;
  try {
    const manifest: Manifest = await (await api()).updateProject(opened.path, update);
    set({ opened: { ...opened, manifest }, error: null });
  } catch (error) {
    set({ error: errorMessage(error) });
  }
}

async function refreshDesks(path: string) {
  const { useWorld } = await import("@/state/world");
  const { useLibrary } = await import("@/state/library");
  if (useWorld.getState().path === path) await useWorld.getState().load(path);
  if (useLibrary.getState().path === path) await useLibrary.getState().load(path);
}

export function sessionWords(
  state: Pick<ProjectState, "baselines" | "opened" | "scene" | "liveWords">,
): number {
  const counts: Record<string, number> = {};
  for (const node of state.opened?.nodes ?? []) counts[node.id] = node.wordCount;
  if (state.scene) counts[state.scene.id] = state.liveWords;
  return sessionDelta(state.baselines, counts);
}
