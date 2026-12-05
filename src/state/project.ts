import { phoneWidth } from "@/mobile/platform";
import { create } from "zustand";
import { sessionDelta } from "@/data/words";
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
} from "@/data/types";
import { errorMessage } from "@/lib/message";
import { projectApi, type ProjectApi, type SceneWriteGuard } from "@/persistence/api";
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
  compare: { id: string; label: string; body: string } | null;
  loadRecent: () => Promise<void>;
  createProject: (name: string, parentDirectory?: string) => Promise<void>;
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
    guard?: SceneWriteGuard,
  ) => Promise<void>;
  createNode: (parentId: string | null, kind: string, title: string) => Promise<void>;
  renameNode: (id: string, title: string) => Promise<void>;
  moveNode: (id: string, parentId: string | null, orderedIds: string[]) => Promise<void>;
  deleteNode: (id: string) => Promise<void>;
  updateFeatures: (features: Features) => Promise<void>;
  updateAi: (ai: ProjectAi) => Promise<void>;
  updateGoal: (words: number) => Promise<void>;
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
  exportBook: (
    bookId: string,
    format: "md" | "docx" | "epub" | "pdf",
    options?: import("@/data/exportBook").ManuscriptOptions,
  ) => Promise<void>;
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
  compare: null,
  async loadRecent() {
    try {
      set({ recent: await (await api()).recent() });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async createProject(name, parentDirectory) {
    set({ busy: true, error: null });
    try {
      const client = await api();
      const parent = parentDirectory ?? (await client.pickDirectory());
      if (!parent) {
        set({ busy: false });
        return;
      }
      const opened = await client.createProject(parent, name);
      const first = opened.lastSceneId ?? opened.nodes.find((n) => n.kind === "scene")?.id;
      const scene = first ? await client.readScene(opened.path, first) : null;
      if (phoneWidth() && scene) localStorage.setItem("joy-scene:" + opened.path, scene.id);
      set({
        opened,
        scene,
        baselines: scene ? withSceneBaseline({}, scene, opened.nodes) : {},
        liveWords: scene ? (opened.nodes.find((node) => node.id === scene.id)?.wordCount ?? 0) : 0,
        compare: null,
        hits: [],
        recent: await client.recent(),
        busy: false,
      });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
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
      const last = phoneWidth()
        ? localStorage.getItem("joy-scene:" + opened.path)
        : opened.lastSceneId;
      const sceneId =
        (opened.nodes.some((n) => n.id === last && n.kind === "scene") ? last : null) ??
        opened.nodes.find((node) => node.kind === "scene")?.id ??
        null;
      const scene = sceneId ? await client.readScene(opened.path, sceneId) : null;
      set({
        opened,
        scene,
        baselines: scene ? withSceneBaseline({}, scene, opened.nodes) : {},
        liveWords: scene ? (opened.nodes.find((node) => node.id === scene.id)?.wordCount ?? 0) : 0,
        compare: null,
        hits: [],
        recent: await client.recent(),
        busy: false,
      });
      if (path) {
        const { useUi } = await import("@/state/ui");
        useUi.getState().showOpening();
      }
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  async selectScene(id) {
    const opened = get().opened;
    if (!opened || get().scene?.id === id) return;
    set({ busy: true, error: null, compare: null });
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
      if (phoneWidth()) localStorage.setItem("joy-scene:" + opened.path, id);
      else await client.updateProject(opened.path, { lastSceneId: id });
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
  async saveScene(id, body, words, yjsBase64, notes, guard) {
    const opened = get().opened;
    const node = opened?.nodes.find((item) => item.id === id);
    if (!opened || !node) return;
    set({ saveState: "saving" });
    try {
      const client = await api();
      await client.writeScene(
        opened.path,
        id,
        body,
        words,
        yjsBase64,
        notes,
        {
          ...node,
          title: get().opened?.nodes.find((item) => item.id === id)?.title ?? node.title,
        },
        guard,
      );
      const current = get().opened;
      if (current?.path !== opened.path) return;
      const nodes = current.nodes.map((item) =>
        item.id === id ? { ...item, wordCount: words } : item,
      );
      const scene = get().scene;
      set({
        opened: { ...current, nodes },
        scene: scene?.id === id ? { ...scene, body, yjsBase64, notes } : scene,
        saveState: "saved",
      });
      const world = useWorld.getState();
      if (world.path === opened.path) {
        const title = get().opened?.nodes.find((item) => item.id === id)?.title ?? node.title;
        const prose = world.prose.some((item) => item.id === id)
          ? world.prose.map((item) => (item.id === id ? { ...item, title, body } : item))
          : [...world.prose, { id, title, kind: "scene", body }];
        useWorld.setState({ prose });
      }
    } catch (error) {
      set({ saveState: "dirty", error: errorMessage(error) });
      if (guard) throw error;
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
      set({
        opened: { ...opened, nodes, lastSceneId: scene?.id ?? null },
        scene,
        compare: null,
        error: null,
      });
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
  async updateGoal(words) {
    await patchManifest(set, get, { sessionGoalWords: words });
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
  async exportBook(bookId, format, options) {
    const opened = get().opened;
    if (!opened) return;
    try {
      const client = await api();
      const book = await client.readBook(opened.path, bookId);
      const {
        bookToDocx,
        bookToEpub,
        bookToMarkdown,
        bookToPdf,
        defaultManuscript,
        exportFileName,
      } = await import("@/data/exportBook");
      const chosen = options ?? defaultManuscript;
      const bytes =
        format === "md"
          ? new TextEncoder().encode(bookToMarkdown(book, chosen))
          : format === "docx"
            ? await bookToDocx(book, chosen)
            : format === "epub"
              ? bookToEpub(book, chosen)
              : await bookToPdf(book, chosen);
      const dest = await client.pickSave(exportFileName(book.title, format));
      if (!dest) return;
      await client.writeExportFile(dest, bytes);
      set({ error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
}));

async function patchManifest(
  set: (partial: Partial<ProjectState>) => void,
  get: () => ProjectState,
  update: { features?: Features; sessionGoalWords?: number; name?: string; ai?: ProjectAi },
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

export function sessionWords(
  state: Pick<ProjectState, "baselines" | "opened" | "scene" | "liveWords">,
): number {
  const counts: Record<string, number> = {};
  for (const node of state.opened?.nodes ?? []) counts[node.id] = node.wordCount;
  if (state.scene) counts[state.scene.id] = state.liveWords;
  return sessionDelta(state.baselines, counts);
}
