import { emptyRevision, normalizeRevision, type RevisionFile } from "@/data/revision";
import { emptyCollections, normalizeCollections, type CollectionFile } from "@/data/collections";
import { emptyCompile, normalizeCompile, type CompileFile } from "@/data/compile";
import { emptyContinuity, type ContinuityState } from "@/data/continuityState";
import { normalizeHistory, type WritingHistory } from "@/data/history";
import { emptyReview, type ReviewFile, type ReviewKind } from "@/data/reviewFile";
import {
  formatLibraryMarkdown,
  normalizeLibraryTags,
  slugifyLibraryTitle,
  type LibraryDoc,
} from "@/data/library";
import { normalizeDictionary } from "@/data/proofread";
import { emptySuggestions, type SuggestionFile } from "@/data/suggestions";
import { normalizeAutoBackup, type AutoBackupSettings, type BackupFile } from "@/data/autoBackup";
import { emptyBoard, type BeatTemplate, type PlotBoard } from "@/data/plot";
import { restoreParent, type TrashItem } from "@/data/trash";
import { parseLabels, searchableSceneText } from "@/data/sceneMeta";
import type { CanonEntry, StoryMap } from "@/data/worldTypes";
import { sameText } from "@/data/sidecar";
import { countWords } from "@/data/words";
import { encodeBase64 } from "@/lib/base64";
import { memoryWorldMethods } from "./memoryWorld";

/** Matches the Rust side and the binder, which names the next book "Book 2". */
export const FIRST_BOOK_TITLE = "Book 1";

/** A stand-in for Google Drive, so its screens can be used and tested in a browser. */
const driveMemory = {
  connected: false,
  on: new Map<string, string>(),
  /** Encrypted projects and their passphrases. They outlast turning sync off, as in Drive. */
  locks: new Map<string, string>(),
  /** Files to choose from. Filled by tests. */
  papers: new Map<string, { name: string; changed: string; text: string }>(),
  picked: [] as string[],
};
/** The text each library document had when it came from Drive. */
const driveTexts = new Map<string, string>();
const RECOVERY = "7Q2M-9XKD-4TRV-0HBN-C8WE-5JYP-3GZA-6SF1";
function openLock(path: string, secret: string) {
  if (secret !== driveMemory.locks.get(path) && secret !== RECOVERY)
    throw new Error("That is not the passphrase or the recovery code for this book.");
}
const plotBoards = new Map<string, PlotBoard>();
const plotTemplates = new Map<string, BeatTemplate[]>();
const continuityMemory = new Map<string, ContinuityState>();
const historyMemory = new Map<string, WritingHistory>();
const compileMemory = new Map<string, CompileFile>();
const assetMemory = new Map<string, string>();
/** Filled by end-to-end tests. */
const elsewhere: string[] = [];
const revisionMemory = new Map<string, RevisionFile>();
const collectionMemory = new Map<string, CollectionFile>();
const reviewMemory = new Map<string, Partial<Record<ReviewKind, ReviewFile>>>();
const recordMemory = new Map<string, string>();
const suggestionMemory = new Map<string, SuggestionFile>();
import { filesFromFolder } from "@/data/scrivener";
import { zipStored } from "@/data/zipStore";
import { applyMove } from "@/data/tree";
import {
  defaultFeatures,
  defaultProjectAi,
  type BookExport,
  type Manifest,
  type MarginNote,
  type NodeMeta,
  type OpenedProject,
  type RecentProject,
  type SnapshotMeta,
} from "@/data/types";
import { emptyBank, normalizeBank, type IdeaBank, type SlateSession } from "@/data/slate";
import type { ProjectApi } from "./api";

interface MemoryBody {
  body: string;
  yjsBase64: string | null;
  notes: MarginNote[];
  synopsis?: string;
  status?: string;
  labels?: string[];
}

interface MemorySnapshot {
  meta: SnapshotMeta;
  body: string;
}

interface MemoryTrash {
  item: TrashItem;
  nodes: NodeMeta[];
  bodies: [string, MemoryBody][];
  snapshots: [string, MemorySnapshot][];
  canon?: CanonEntry;
  map?: StoryMap;
  mapImage?: { name: string; base64: string } | null;
  library?: LibraryDoc;
}

interface MemoryProject {
  manifest: Manifest;
  nodes: NodeMeta[];
  bodies: Map<string, MemoryBody>;
  snapshots: Map<string, MemorySnapshot>;
  library: Map<string, LibraryDoc>;
  lastSceneId: string | null;
  trash: MemoryTrash[];
}

const projects = new Map<string, MemoryProject>();
const autoBackupSettings = new Map<string, AutoBackupSettings>();
const autoBackupZips = new Map<string, { file: BackupFile; project: MemoryProject }[]>();
const slateMemory = new Map<string, Map<string, SlateSession>>();
const ideaMemory = new Map<string, IdeaBank>();
const recent: RecentProject[] = [];

function stamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/u, "Z");
}

function id(): string {
  return crypto.randomUUID();
}

function remember(path: string, name: string) {
  const index = recent.findIndex((item) => item.path === path);
  if (index >= 0) recent.splice(index, 1);
  recent.unshift({ path, name, opened: stamp() });
  recent.splice(8);
}

function requireProject(path: string): MemoryProject {
  const project = projects.get(path);
  if (!project) throw new Error("That folder is not a Joy project.");
  return project;
}

function node(kind: string, title: string, parentId: string | null, order: number): NodeMeta {
  const nodeId = id();
  return { id: nodeId, kind, title, parentId, order, wordCount: 0, path: `${kind}/${nodeId}.md` };
}

function descendants(nodes: NodeMeta[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of nodes) {
      if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
        ids.add(item.id);
        grew = true;
      }
    }
  }
  return ids;
}

function download(name: string, bytes: Uint8Array, type: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function snapshotGroup(path: string, sceneIds: string[], label: string): SnapshotMeta[] {
  const project = requireProject(path);
  const group = id();
  const made: SnapshotMeta[] = [];
  for (const sceneId of sceneIds) {
    const body = project.bodies.get(sceneId)?.body ?? "";
    const meta: SnapshotMeta = {
      id: id(),
      sceneId,
      label: label.trim() || "Snapshot",
      wordCount: project.nodes.find((item) => item.id === sceneId)?.wordCount ?? 0,
      created: stamp(),
      group,
    };
    project.snapshots.set(meta.id, { meta, body });
    made.push(meta);
  }
  return made;
}

function opened(path: string, project: MemoryProject): OpenedProject {
  return {
    path,
    manifest: project.manifest,
    nodes: project.nodes.map((item) => ({ ...item })),
    lastSceneId: project.lastSceneId,
  };
}

function stashDesk(
  path: string,
  title: string,
  kind: "canon" | "map" | "library",
  parentTitle: string,
  nodeId: string,
  extra: Pick<MemoryTrash, "canon" | "map" | "mapImage" | "library">,
) {
  const project = requireProject(path);
  project.trash.push({
    item: {
      id: id(),
      nodeId,
      kind,
      title,
      parentId: null,
      parentTitle,
      order: 0,
      deletedAt: stamp(),
      relativePath: kind,
    },
    nodes: [],
    bodies: [],
    snapshots: [],
    ...extra,
  });
}

async function restoreDesk(path: string, record: MemoryTrash) {
  if (record.canon) {
    const world = await memoryWorldMethods.loadWorld(path);
    if (world.entries.some((entry) => entry.id === record.canon?.id)) {
      throw new Error("That item is already in the project.");
    }
    await memoryWorldMethods.writeEntry(path, record.canon);
    return;
  }
  if (record.map) {
    const world = await memoryWorldMethods.loadWorld(path);
    if (world.maps.some((map) => map.id === record.map?.id)) {
      throw new Error("That item is already in the project.");
    }
    await memoryWorldMethods.writeMap(path, record.map);
    if (record.mapImage) {
      await memoryWorldMethods.writeMapImage(
        path,
        record.map.id,
        record.mapImage.name,
        record.mapImage.base64,
      );
    }
    return;
  }
  if (record.library) {
    const project = requireProject(path);
    if (project.library.has(record.library.id)) {
      throw new Error("That item is already in the project.");
    }
    project.library.set(record.library.id, {
      ...record.library,
      tags: [...record.library.tags],
    });
  }
}

export const memoryApi: ProjectApi = {
  async recent() {
    return recent.map((item) => ({ ...item }));
  },
  async driveStatus(path) {
    return {
      available: true,
      connected: driveMemory.connected,
      on: path !== null && driveMemory.on.has(path),
      synced: driveMemory.on.get(path ?? "") ?? "",
      encrypted: path !== null && driveMemory.on.has(path) && driveMemory.locks.has(path),
      locked: false,
      moving: false,
    };
  },
  async driveConnect() {
    driveMemory.connected = true;
    return "writer@example.com";
  },
  async driveDisconnect() {
    driveMemory.connected = false;
  },
  async drivePick() {
    if (driveMemory.picked.length === 0) return null;
    driveMemory.connected = true;
    return { account: "you@example.com", files: [...driveMemory.picked] };
  },
  async driveRead(paperId) {
    const paper = driveMemory.papers.get(paperId);
    if (!paper) return null;
    const base64 = encodeBase64(new TextEncoder().encode(paper.text));
    return { fileName: paper.name, changed: paper.changed, base64 };
  },
  async driveChanges(ids) {
    const found = ids.flatMap((key) => {
      const paper = driveMemory.papers.get(key);
      return paper ? [[key, paper.changed] as const] : [];
    });
    return Object.fromEntries(found);
  },
  async driveTurnOn(path) {
    if (driveMemory.locks.has(path)) return true;
    driveMemory.on.set(path, "");
    return false;
  },
  async driveUnlock(path, secret) {
    openLock(path, secret);
    driveMemory.on.set(path, "");
  },
  async driveEncrypt(path, passphrase) {
    driveMemory.locks.set(path, passphrase);
    driveMemory.on.set(path, "");
    return RECOVERY;
  },
  async driveDecrypt(path) {
    driveMemory.locks.delete(path);
  },
  async drivePassphrase(path, passphrase) {
    driveMemory.locks.set(path, passphrase);
    return RECOVERY;
  },
  async driveTurnOff(path) {
    driveMemory.on.delete(path);
  },
  async driveSync(path) {
    driveMemory.on.set(path, new Date().toISOString());
    return { sent: 0, received: 0, changed: false, again: false, notices: [] };
  },
  async driveProjects() {
    return [...driveMemory.on.keys()].map((folder) => ({
      folder,
      name: driveMemory.locks.has(folder)
        ? "Encrypted project 4F2A"
        : (folder.split("/").pop() ?? folder),
      locked: driveMemory.locks.has(folder),
    }));
  },
  async driveOpen(folder, _name, _parentDir, secret) {
    if (driveMemory.locks.has(folder)) openLock(folder, secret ?? "");
    return folder;
  },
  async phoneFolder() {
    return "/projects";
  },
  async pickDirectory() {
    return "/memory";
  },
  async pickSave(defaultName) {
    return `/memory/exports/${defaultName}`;
  },
  async createProject(_parent, name) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.includes("/") || trimmed.includes("\\")) {
      throw new Error("Give the project a name that can be a folder.");
    }
    const path = `/memory/${trimmed}`;
    if (projects.has(path)) throw new Error("A folder with that name is already there.");
    const now = stamp();
    const series = node("series", trimmed, null, 0);
    // The series carries the project's name; the first book gets its own, so the
    // binder does not show the same name twice.
    const book = node("book", FIRST_BOOK_TITLE, series.id, 0);
    const chapter = node("chapter", "Chapter 1", book.id, 0);
    const scene = node("scene", "Scene 1", chapter.id, 0);
    const project: MemoryProject = {
      manifest: {
        formatVersion: 1,
        id: id(),
        name: trimmed,
        created: now,
        updated: now,
        features: defaultFeatures(),
        sessionGoalWords: 500,
        ai: defaultProjectAi(),
        dictionary: [],
      },
      nodes: [series, book, chapter, scene],
      bodies: new Map([[scene.id, { body: "", yjsBase64: null, notes: [] }]]),
      snapshots: new Map(),
      library: new Map(),
      lastSceneId: scene.id,
      trash: [],
    };
    projects.set(path, project);
    remember(path, trimmed);
    return opened(path, project);
  },
  async openProject(path) {
    const project = requireProject(path);
    remember(path, project.manifest.name);
    return opened(path, project);
  },
  async updateProject(path, update) {
    const project = requireProject(path);
    if (update.name) project.manifest.name = update.name.trim();
    if (update.features) project.manifest.features = update.features;
    if (update.sessionGoalWords) {
      project.manifest.sessionGoalWords = Math.min(100000, Math.max(1, update.sessionGoalWords));
    }
    if (update.ai) project.manifest.ai = update.ai;
    if (update.spelling) project.manifest.spelling = update.spelling;
    if (update.form !== undefined) project.manifest.form = update.form;
    if (update.dictionary) project.manifest.dictionary = normalizeDictionary(update.dictionary);
    if (update.lastSceneId !== undefined) {
      project.lastSceneId = update.lastSceneId || null;
    }
    project.manifest.updated = stamp();
    return {
      ...project.manifest,
      features: { ...project.manifest.features },
      dictionary: [...(project.manifest.dictionary ?? [])],
    };
  },
  async readScene(path, sceneId) {
    const project = requireProject(path);
    const body = project.bodies.get(sceneId) ?? { body: "", yjsBase64: null, notes: [] };
    const snapshots = [...project.snapshots.values()]
      .filter((item) => item.meta.sceneId === sceneId)
      .map((item) => item.meta)
      .sort((a, b) => b.created.localeCompare(a.created));
    return {
      id: sceneId,
      body: body.body,
      yjsBase64: body.yjsBase64,
      notes: body.notes.map((note) => ({ ...note })),
      snapshots,
      synopsis: body.synopsis?.trim() ?? "",
      status: body.status?.trim() ?? "",
      labels: body.labels ? parseLabels(body.labels.join(", ")) : [],
    };
  },
  async writeScene(path, sceneId, body, words, yjsBase64, notes, meta, known) {
    const project = requireProject(path);
    const previous = project.bodies.get(sceneId);
    const onDisk = previous?.body ?? "";
    const kept =
      known && onDisk.trim() && ![body, ...known].some((item) => sameText(item, onDisk))
        ? await this.snapshotText(path, sceneId, onDisk, "Changed outside Joy")
        : null;
    project.bodies.set(sceneId, {
      body,
      yjsBase64,
      notes: notes.map((note) => ({ ...note })),
      synopsis: previous?.synopsis,
      status: previous?.status,
      labels: previous?.labels,
    });
    project.nodes = project.nodes.map((item) =>
      item.id === sceneId ? { ...item, wordCount: words, title: meta.title } : item,
    );
    return kept;
  },
  async replaceSceneText(path, sceneId, body, words, notes, meta, label) {
    const project = requireProject(path);
    await this.takeSnapshot(path, sceneId, label);
    const previous = project.bodies.get(sceneId);
    project.bodies.set(sceneId, {
      body,
      yjsBase64: null,
      notes: notes.map((note) => ({ ...note })),
      synopsis: previous?.synopsis,
      status: previous?.status,
      labels: previous?.labels,
    });
    project.nodes = project.nodes.map((item) =>
      item.id === sceneId ? { ...item, wordCount: words, title: meta.title } : item,
    );
    return this.readScene(path, sceneId);
  },
  async writeSceneMeta(path, sceneId, synopsis, status, labels) {
    const project = requireProject(path);
    const scene = project.nodes.find((item) => item.id === sceneId);
    if (!scene || scene.kind !== "scene") throw new Error("That item is not a scene.");
    const current = project.bodies.get(sceneId) ?? { body: "", yjsBase64: null, notes: [] };
    project.bodies.set(sceneId, {
      ...current,
      synopsis: synopsis.trim(),
      status: status.trim(),
      labels: parseLabels(labels.join(", ")),
    });
    return this.readScene(path, sceneId);
  },
  async readChapterBody(path, chapterId) {
    const project = requireProject(path);
    const chapter = project.nodes.find((item) => item.id === chapterId);
    if (!chapter || chapter.kind !== "chapter") throw new Error("That item is not a chapter.");
    return project.bodies.get(chapterId)?.body ?? "";
  },
  pickScrivener() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.webkitdirectory = true;
      input.oncancel = () => resolve(null);
      input.onchange = () => resolve(filesFromFolder(input.files ?? []));
      input.click();
    });
  },
  async writeChapterBody(path, chapterId, body) {
    const project = requireProject(path);
    const chapter = project.nodes.find((item) => item.id === chapterId);
    if (!chapter || chapter.kind !== "chapter") throw new Error("That item is not a chapter.");
    const stored = body.trim();
    const current = project.bodies.get(chapterId) ?? { body: "", yjsBase64: null, notes: [] };
    project.bodies.set(chapterId, { ...current, body: stored });
    return stored;
  },
  async createNode(path, parentId, kind, title) {
    const project = requireProject(path);
    const order =
      Math.max(
        -1,
        ...project.nodes
          .filter((item) => item.parentId === parentId && item.kind === kind)
          .map((item) => item.order),
      ) + 1;
    const created = node(kind, title.trim() || "Untitled", parentId, order);
    project.nodes = [...project.nodes, created];
    if (kind === "scene") project.bodies.set(created.id, { body: "", yjsBase64: null, notes: [] });
    return created;
  },
  async renameNode(path, nodeId, title) {
    const project = requireProject(path);
    const trimmed = title.trim();
    if (!trimmed) throw new Error("Give it a name.");
    project.nodes = project.nodes.map((item) =>
      item.id === nodeId ? { ...item, title: trimmed } : item,
    );
    const found = project.nodes.find((item) => item.id === nodeId);
    if (!found) throw new Error("That item is not in the project.");
    return found;
  },
  async moveNode(path, nodeId, parentId, orderedIds) {
    const project = requireProject(path);
    project.nodes = applyMove(project.nodes, nodeId, { parentId, orderedIds });
    return project.nodes.map((item) => ({ ...item }));
  },
  async deleteNode(path, nodeId) {
    const project = requireProject(path);
    const gone = descendants(project.nodes, nodeId);
    const removed = project.nodes.find((item) => item.id === nodeId);
    if (
      removed &&
      (removed.kind === "scene" || removed.kind === "chapter" || removed.kind === "book")
    ) {
      const parent = project.nodes.find((item) => item.id === removed.parentId);
      const bodies: [string, MemoryBody][] = [];
      for (const goneId of gone) {
        const body = project.bodies.get(goneId);
        if (body) {
          bodies.push([
            goneId,
            {
              body: body.body,
              yjsBase64: body.yjsBase64,
              notes: body.notes.map((note) => ({ ...note })),
            },
          ]);
        }
      }
      const snapshots: [string, MemorySnapshot][] = [];
      for (const [snapId, snap] of project.snapshots) {
        if (gone.has(snap.meta.sceneId)) {
          snapshots.push([snapId, { meta: { ...snap.meta }, body: snap.body }]);
        }
      }
      project.trash.push({
        item: {
          id: id(),
          nodeId: removed.id,
          kind: removed.kind,
          title: removed.title,
          parentId: removed.parentId,
          parentTitle: parent?.title ?? "",
          order: removed.order,
          deletedAt: stamp(),
          relativePath: removed.path,
        },
        nodes: project.nodes.filter((item) => gone.has(item.id)).map((item) => ({ ...item })),
        bodies,
        snapshots,
      });
      for (const [snapId] of snapshots) project.snapshots.delete(snapId);
    }
    project.nodes = project.nodes.filter((item) => !gone.has(item.id));
    for (const goneId of gone) project.bodies.delete(goneId);
    if (removed) {
      const siblings = project.nodes
        .filter((item) => item.kind === removed.kind && item.parentId === removed.parentId)
        .sort((a, b) => a.order - b.order);
      const orders = new Map(siblings.map((item, index) => [item.id, index]));
      project.nodes = project.nodes.map((item) =>
        orders.has(item.id) ? { ...item, order: orders.get(item.id) ?? item.order } : item,
      );
    }
    if (project.lastSceneId && gone.has(project.lastSceneId)) {
      project.lastSceneId = project.nodes.find((item) => item.kind === "scene")?.id ?? null;
    }
    return project.nodes.map((item) => ({ ...item }));
  },
  async listTrash(path) {
    return requireProject(path).trash.map((record) => ({ ...record.item }));
  },
  async restoreTrash(path, trashId) {
    const project = requireProject(path);
    const index = project.trash.findIndex((record) => record.item.id === trashId);
    if (index < 0) throw new Error("That is not in the trash.");
    const [record] = project.trash.splice(index, 1);
    if (record.canon || record.map || record.library) {
      try {
        await restoreDesk(path, record);
      } catch (error) {
        project.trash.splice(index, 0, record);
        throw error;
      }
      return project.nodes.map((node) => ({ ...node }));
    }
    if (project.nodes.some((node) => node.id === record.item.nodeId)) {
      project.trash.splice(index, 0, record);
      throw new Error("That item is already in the project.");
    }
    const parent = restoreParent(project.nodes, record.item);
    if (!parent) {
      project.trash.splice(index, 0, record);
      throw new Error("Restore its parent first. Nothing of the right kind is left to hold it.");
    }
    const nodes = record.nodes.map((node) =>
      node.id === record.item.nodeId ? { ...node, parentId: parent } : { ...node },
    );
    project.nodes = [...project.nodes, ...nodes];
    const siblings = project.nodes
      .filter(
        (node) =>
          node.kind === record.item.kind &&
          node.parentId === parent &&
          node.id !== record.item.nodeId,
      )
      .sort((a, b) => a.order - b.order);
    const ordered = siblings.map((node) => node.id);
    const at = Math.min(Math.max(record.item.order, 0), ordered.length);
    ordered.splice(at, 0, record.item.nodeId);
    const orders = new Map(ordered.map((nodeId, position) => [nodeId, position]));
    project.nodes = project.nodes.map((node) =>
      orders.has(node.id) ? { ...node, order: orders.get(node.id) ?? node.order } : node,
    );
    for (const [bodyId, body] of record.bodies) project.bodies.set(bodyId, body);
    for (const [snapId, snap] of record.snapshots) project.snapshots.set(snapId, snap);
    return project.nodes.map((node) => ({ ...node }));
  },
  async restoreAllTrash(path) {
    const project = requireProject(path);
    let guard = project.trash.length + 1;
    while (project.trash.length > 0 && guard > 0) {
      guard -= 1;
      const next = project.trash.find((record) => {
        const parent = record.item.parentId;
        if (!parent) return true;
        if (project.nodes.some((node) => node.id === parent)) return true;
        return !project.trash.some(
          (other) =>
            other.item.nodeId === parent ||
            other.nodes.some((node) => node.id === parent && node.id !== record.item.nodeId),
        );
      });
      if (!next) throw new Error("Some trashed items could not be restored.");
      await memoryApi.restoreTrash(path, next.item.id);
    }
    return project.nodes.map((node) => ({ ...node }));
  },
  async takeSnapshot(path, sceneId, label) {
    const project = requireProject(path);
    const body = project.bodies.get(sceneId)?.body ?? "";
    const meta: SnapshotMeta = {
      id: id(),
      sceneId,
      label: label.trim() || "Snapshot",
      wordCount: project.nodes.find((item) => item.id === sceneId)?.wordCount ?? 0,
      created: stamp(),
    };
    project.snapshots.set(meta.id, { meta, body });
    return meta;
  },
  async snapshotText(path, sceneId, body, label) {
    const project = requireProject(path);
    const meta: SnapshotMeta = {
      id: id(),
      sceneId,
      label,
      wordCount: countWords(body),
      created: stamp(),
    };
    project.snapshots.set(meta.id, { meta, body });
    return meta;
  },
  async snapshotChapter(path, chapterId, label) {
    const project = requireProject(path);
    const scenes = project.nodes
      .filter((item) => item.kind === "scene" && item.parentId === chapterId)
      .map((item) => item.id);
    return snapshotGroup(path, scenes, label);
  },
  async snapshotProject(path, label) {
    const project = requireProject(path);
    const scenes = project.nodes.filter((item) => item.kind === "scene").map((item) => item.id);
    return snapshotGroup(path, scenes, label);
  },
  async deleteSnapshot(path, snapshotId) {
    const project = requireProject(path);
    if (!project.snapshots.has(snapshotId)) throw new Error("That snapshot is gone.");
    project.snapshots.delete(snapshotId);
  },
  async readSnapshot(path, snapshotId) {
    const project = requireProject(path);
    const snapshot = project.snapshots.get(snapshotId);
    if (!snapshot) throw new Error("That snapshot is gone.");
    return { meta: snapshot.meta, body: snapshot.body };
  },
  async restoreSnapshot(path, sceneId, snapshotId) {
    const project = requireProject(path);
    const snapshot = project.snapshots.get(snapshotId);
    if (!snapshot || snapshot.meta.sceneId !== sceneId)
      throw new Error("That snapshot belongs to another scene.");
    await this.takeSnapshot(path, sceneId, "Before restore");
    const current = project.bodies.get(sceneId) ?? { body: "", yjsBase64: null, notes: [] };
    project.bodies.set(sceneId, { ...current, body: snapshot.body, yjsBase64: null });
    return this.readScene(path, sceneId);
  },
  async readBook(path, bookId) {
    const project = requireProject(path);
    const book = project.nodes.find((item) => item.id === bookId && item.kind === "book");
    if (!book) throw new Error("Choose a book to export.");
    const chapters = project.nodes
      .filter((item) => item.kind === "chapter" && item.parentId === bookId)
      .sort((a, b) => a.order - b.order);
    const exported: BookExport = {
      title: book.title,
      chapters: chapters.map((chapter) => ({
        title: chapter.title,
        synopsis: project.bodies.get(chapter.id)?.body ?? "",
        scenes: project.nodes
          .filter((item) => item.kind === "scene" && item.parentId === chapter.id)
          .sort((a, b) => a.order - b.order)
          .map((scene) => ({
            title: scene.title,
            body: project.bodies.get(scene.id)?.body ?? "",
            notes: project.bodies.get(scene.id)?.notes ?? [],
          })),
      })),
    };
    return exported;
  },
  async backup(path, dest) {
    const project = requireProject(path);
    const encoder = new TextEncoder();
    const files = [
      { name: "joy.project.json", data: encoder.encode(JSON.stringify(project.manifest, null, 2)) },
      ...[...project.bodies.entries()].map(([sceneId, body]) => ({
        name: `scenes/${sceneId}.md`,
        data: encoder.encode(body.body),
      })),
      ...[...project.library.values()].map((doc) => ({
        name: `library/${doc.slug}.md`,
        data: encoder.encode(formatLibraryMarkdown(doc)),
      })),
      ...[...(slateMemory.get(path)?.values() ?? [])].map((session) => ({
        name: `slate/sessions/${session.id}.md`,
        data: encoder.encode(session.body),
      })),
      {
        name: "slate/ideas.json",
        data: encoder.encode(JSON.stringify(ideaMemory.get(path) ?? emptyBank(), null, 2)),
      },
    ];
    const name = dest.split("/").pop() || "joy-backup.zip";
    download(name, zipStored(files), "application/zip");
  },
  async readAutoBackup(path) {
    requireProject(path);
    return normalizeAutoBackup(autoBackupSettings.get(path));
  },
  async writeAutoBackup(path, settings) {
    requireProject(path);
    const next = normalizeAutoBackup(settings);
    autoBackupSettings.set(path, next);
    return next;
  },
  async runAutoBackup(path, moment) {
    const project = requireProject(path);
    const settings = normalizeAutoBackup(autoBackupSettings.get(path));
    if (settings.when !== moment && settings.when !== "both") return null;
    const folder = settings.folder || `${path} backups`;
    const name = `${folder}/${project.manifest.name}-${id().slice(0, 8)}.zip`;
    const file = { path: name, saved: stamp(), bytes: 0 };
    const kept = [{ file, project: structuredClone(project) }, ...(autoBackupZips.get(path) ?? [])];
    autoBackupZips.set(path, kept.slice(0, settings.keep));
    return name;
  },
  async listBackups(path) {
    return (autoBackupZips.get(path) ?? []).map((item) => ({ ...item.file }));
  },
  async pickBackup() {
    return [...autoBackupZips.values()].flat()[0]?.file.path ?? null;
  },
  async restoreBackup(zipPath) {
    const found = [...autoBackupZips.values()].flat().find((item) => item.file.path === zipPath);
    if (!found) throw new Error("That file is not a Joy backup, or it is damaged.");
    const project = structuredClone(found.project);
    const base = `${project.manifest.name.split(" restored ")[0]} restored ${stamp().slice(0, 10)}`;
    let name = base;
    for (let number = 2; projects.has(`/memory/${name}`); number += 1) name = `${base} ${number}`;
    project.manifest.name = name;
    projects.set(`/memory/${name}`, project);
    return `/memory/${name}`;
  },
  async writeExportFile(dest, bytes) {
    const name = dest.split("/").pop() || "export";
    const types: Record<string, string> = {
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      epub: "application/epub+zip",
      pdf: "application/pdf",
    };
    const type = types[name.split(".").pop() ?? ""] ?? "text/markdown";
    download(name, bytes, type);
  },
  async search(path, query) {
    const project = requireProject(path);
    const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (terms.length === 0) return [];
    const nodeHits = project.nodes
      .filter((item) => {
        const stored = project.bodies.get(item.id);
        const body =
          item.kind === "scene"
            ? searchableSceneText(stored?.body ?? "", {
                synopsis: stored?.synopsis,
                status: stored?.status,
                labels: stored?.labels,
              })
            : (stored?.body ?? "");
        const haystack = `${item.title}\n${body}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        parentId: item.parentId,
        snippet: project.bodies.get(item.id)?.body.slice(0, 140) ?? item.title,
      }));
    const libraryHits = [...project.library.values()]
      .filter((doc) => {
        const haystack = `${doc.title}\n${doc.tags.join(" ")}\n${doc.body}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      })
      .map((doc) => ({
        id: doc.id,
        kind: "library",
        title: doc.title,
        parentId: null,
        snippet: snippetFor(doc.body, terms) || doc.title,
        label: "Library",
      }));
    return [...nodeHits, ...libraryHits].slice(0, 40);
  },
  async rebuildIndex() {
    return undefined;
  },
  loadWorld: (path) => memoryWorldMethods.loadWorld(path),
  writeEntry: (path, entry) => memoryWorldMethods.writeEntry(path, entry),
  async deleteEntry(path, id) {
    const entry = (await memoryWorldMethods.loadWorld(path)).entries.find((item) => item.id === id);
    if (entry) stashDesk(path, entry.title, "canon", "Canon", entry.id, { canon: entry });
    await memoryWorldMethods.deleteEntry(path, id);
  },
  writeTemplates: (path, templates) => memoryWorldMethods.writeTemplates(path, templates),
  writeMap: (path, map) => memoryWorldMethods.writeMap(path, map),
  async deleteMap(path, id) {
    const world = await memoryWorldMethods.loadWorld(path);
    const map = world.maps.find((item) => item.id === id);
    const image = await memoryWorldMethods.readMapImage(path, id);
    if (map) {
      stashDesk(path, map.title, "map", "Maps", map.id, {
        map,
        mapImage: image ? { name: image.name, base64: image.base64 } : null,
      });
    }
    await memoryWorldMethods.deleteMap(path, id);
  },
  writeMapImage: (path, id, fileName, bytesBase64) =>
    memoryWorldMethods.writeMapImage(path, id, fileName, bytesBase64),
  readMapImage: (path, id) => memoryWorldMethods.readMapImage(path, id),
  writeCalendar: (path, calendar) => memoryWorldMethods.writeCalendar(path, calendar),
  deleteCalendar: (path, id) => memoryWorldMethods.deleteCalendar(path, id),
  writeTimeline: (path, timeline) => memoryWorldMethods.writeTimeline(path, timeline),
  deleteTimeline: (path, id) => memoryWorldMethods.deleteTimeline(path, id),
  writeGraph: (path, graph) => memoryWorldMethods.writeGraph(path, graph),
  deleteGraph: (path, id) => memoryWorldMethods.deleteGraph(path, id),
  async loadBoard(path: string) {
    return structuredClone(plotBoards.get(path) ?? emptyBoard());
  },
  async writeBoard(path: string, board: PlotBoard) {
    plotBoards.set(path, structuredClone(board));
  },
  async loadPlotTemplates(path: string) {
    return structuredClone(plotTemplates.get(path) ?? []);
  },
  async writePlotTemplates(path: string, templates: BeatTemplate[]) {
    plotTemplates.set(path, structuredClone(templates));
  },
  async loadContinuity(path: string) {
    return structuredClone(continuityMemory.get(path) ?? emptyContinuity());
  },
  async writeContinuity(path: string, state: ContinuityState) {
    continuityMemory.set(path, structuredClone(state));
  },
  async startDictation() {
    throw new Error("Dictation works in the desktop app.");
  },
  async markProjectOpen() {
    return [...elsewhere];
  },
  async markProjectClosed() {},
  async loadRevision(path) {
    requireProject(path);
    return structuredClone(revisionMemory.get(path) ?? emptyRevision());
  },
  async writeRevision(path, file) {
    requireProject(path);
    const next = normalizeRevision(file);
    revisionMemory.set(path, next);
    return structuredClone(next);
  },
  async loadCollections(path) {
    requireProject(path);
    return normalizeCollections(collectionMemory.get(path) ?? emptyCollections());
  },
  async writeCollections(path, file) {
    requireProject(path);
    const next = normalizeCollections(file);
    collectionMemory.set(path, next);
    return next;
  },
  async loadCompile(path) {
    requireProject(path);
    return normalizeCompile(compileMemory.get(path) ?? emptyCompile());
  },
  async writeCompile(path, file) {
    requireProject(path);
    const next = normalizeCompile(file);
    compileMemory.set(path, next);
    return next;
  },
  async loadHistory(path) {
    requireProject(path);
    return normalizeHistory(historyMemory.get(path) ?? null);
  },
  async writeHistory(path, history) {
    requireProject(path);
    const next = normalizeHistory(history);
    historyMemory.set(path, next);
    return next;
  },
  async loadReview(path, kind) {
    requireProject(path);
    return structuredClone(reviewMemory.get(path)?.[kind] ?? emptyReview());
  },
  async writeReview(path, kind, file) {
    requireProject(path);
    const current = reviewMemory.get(path) ?? {};
    current[kind] = structuredClone(file);
    reviewMemory.set(path, current);
  },
  async readRecord(path: string) {
    return recordMemory.get(path) ?? "";
  },
  async addToRecord(path: string, line: string) {
    recordMemory.set(path, `${recordMemory.get(path) ?? ""}${line}\n`);
  },
  async loadSuggestions(path: string) {
    return structuredClone(suggestionMemory.get(path) ?? emptySuggestions());
  },
  async writeSuggestions(path: string, file: SuggestionFile) {
    suggestionMemory.set(path, structuredClone(file));
  },
  async readAsset(path, name) {
    return assetMemory.get(`${path}/${name}`) ?? null;
  },
  async writeAsset(path: string, fileName: string, bytesBase64: string) {
    const dot = fileName.lastIndexOf(".");
    const stem = fileName.slice(0, dot).replace(/[^A-Za-z0-9]/g, "-");
    const stored = `${stem}-${crypto.randomUUID().slice(0, 8)}${fileName.slice(dot).toLowerCase()}`;
    assetMemory.set(`${path}/${stored}`, bytesBase64);
    const current = continuityMemory.get(path) ?? emptyContinuity();
    continuityMemory.set(path, current);
    return stored;
  },
  async listProse(path) {
    const project = requireProject(path);
    const scenes = project.nodes
      .filter((node) => node.kind === "scene" || node.kind === "chapter" || node.kind === "book")
      .map((node) => ({
        id: node.id,
        title: node.title,
        kind: node.kind,
        body: project.bodies.get(node.id)?.body ?? "",
      }));
    return memoryWorldMethods.listProse(path, scenes);
  },
  async listSceneMeta(path) {
    const project = requireProject(path);
    return project.nodes
      .filter((node) => node.kind === "scene")
      .map((node) => {
        const body = project.bodies.get(node.id);
        return {
          id: node.id,
          synopsis: body?.synopsis?.trim() ?? "",
          status: body?.status?.trim() ?? "",
          labels: body?.labels ?? [],
        };
      });
  },
  async listLibrary(path) {
    const project = requireProject(path);
    return [...project.library.values()]
      .map((doc) => ({ ...doc, tags: [...doc.tags] }))
      .sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title));
  },
  async readLibraryDoc(path, docId) {
    const project = requireProject(path);
    const doc = project.library.get(docId);
    if (!doc) throw new Error("That library document is not in the project.");
    return { ...doc, tags: [...doc.tags] };
  },
  async createLibraryDoc(path, input) {
    const project = requireProject(path);
    const title = input.title.trim();
    if (!title) throw new Error("Give the document a title.");
    const now = stamp();
    const slug = slugifyLibraryTitle(
      title,
      [...project.library.values()].map((item) => item.slug),
    );
    const doc: LibraryDoc = {
      id: id(),
      slug,
      title,
      tags: normalizeLibraryTags(input.tags),
      sourceFileName: input.sourceFileName?.trim() || null,
      added: now,
      updated: now,
      useInChat: input.useInChat ?? true,
      body: input.body ?? "",
      drive: input.drive ?? null,
      edited: false,
    };
    if (doc.drive) driveTexts.set(doc.id, doc.body);
    project.library.set(doc.id, doc);
    return { ...doc, tags: [...doc.tags] };
  },
  async updateLibraryDoc(path, docId, update) {
    const project = requireProject(path);
    const existing = project.library.get(docId);
    if (!existing) throw new Error("That library document is not in the project.");
    const title = update.title !== undefined ? update.title.trim() : existing.title;
    if (!title) throw new Error("Give the document a title.");
    const next: LibraryDoc = {
      ...existing,
      title,
      tags: update.tags !== undefined ? normalizeLibraryTags(update.tags) : [...existing.tags],
      useInChat: update.useInChat !== undefined ? update.useInChat : existing.useInChat,
      body: update.body !== undefined ? update.body : existing.body,
      drive: update.drive ?? existing.drive,
      updated: stamp(),
    };
    if (update.drive && update.body !== undefined) driveTexts.set(docId, next.body);
    next.edited = Boolean(next.drive) && driveTexts.get(docId) !== next.body;
    project.library.set(docId, next);
    return { ...next, tags: [...next.tags] };
  },
  async deleteLibraryDoc(path, docId) {
    const project = requireProject(path);
    const doc = project.library.get(docId);
    if (!doc) throw new Error("That library document is not in the project.");
    stashDesk(path, doc.title, "library", "Library", doc.id, {
      library: { ...doc, tags: [...doc.tags] },
    });
    project.library.delete(docId);
  },
  async listSlateSessions(path) {
    requireProject(path);
    return [...(slateMemory.get(path)?.values() ?? [])]
      .map((session) => structuredClone(session))
      .sort((a, b) => b.created.localeCompare(a.created));
  },
  async writeSlateSession(path, session) {
    requireProject(path);
    if (!/^[\w-]{1,80}$/u.test(session.id)) throw new Error("That session id is not valid.");
    const sessions = slateMemory.get(path) ?? new Map<string, SlateSession>();
    sessions.set(session.id, structuredClone(session));
    slateMemory.set(path, sessions);
  },
  async deleteSlateSession(path, sessionId) {
    requireProject(path);
    slateMemory.get(path)?.delete(sessionId);
  },
  async loadIdeaBank(path) {
    requireProject(path);
    return normalizeBank(structuredClone(ideaMemory.get(path) ?? emptyBank()));
  },
  async writeIdeaBank(path, bank) {
    requireProject(path);
    ideaMemory.set(path, structuredClone(bank));
  },
};

function snippetFor(body: string, terms: string[]): string {
  const compact = body.replace(/\s+/g, " ").trim();
  if (!compact) return "";
  const lower = compact.toLowerCase();
  const hit = terms.map((term) => lower.indexOf(term)).find((index) => index >= 0) ?? 0;
  const start = Math.max(0, hit - 40);
  const slice = compact.slice(start, start + 140).trim();
  return start > 0 ? `… ${slice}` : slice;
}

// End-to-end tests stand in for the connector: they add suggestions the way Claude would.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __joyTest?: unknown }).__joyTest = {
    nodes() {
      const path = [...projects.keys()].at(-1);
      return path ? structuredClone(requireProject(path).nodes) : [];
    },
    suggest(item: SuggestionFile["items"][number]) {
      const path = [...projects.keys()].at(-1);
      if (!path) throw new Error("Open a project first.");
      const file = suggestionMemory.get(path) ?? emptySuggestions();
      suggestionMemory.set(path, { items: [...file.items, structuredClone(item)] });
    },
    /** Changes a scene's Markdown and leaves its sidecar, the way another program would. */
    editOutside(sceneId: string, body: string) {
      const path = [...projects.keys()].at(-1);
      const current = path ? requireProject(path).bodies.get(sceneId) : undefined;
      if (!path || !current) throw new Error("Write in the scene first.");
      requireProject(path).bodies.set(sceneId, { ...current, body });
    },
    /** Puts a file in the stand-in Drive. The next look through Drive chooses all of them. */
    drivePaper(paperId: string, name: string, text: string, changed: string) {
      driveMemory.papers.set(paperId, { name, text, changed });
      driveMemory.picked = [...driveMemory.papers.keys()];
    },
    openElsewhere(computer: string) {
      elsewhere.push(computer);
    },
    body(sceneId: string) {
      const path = [...projects.keys()].at(-1);
      return path ? (requireProject(path).bodies.get(sceneId)?.body ?? "") : "";
    },
    suggestions() {
      const path = [...projects.keys()].at(-1);
      return path ? structuredClone(suggestionMemory.get(path) ?? emptySuggestions()) : null;
    },
  };
}
