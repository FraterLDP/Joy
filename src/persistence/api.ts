import type {
  BookExport,
  Manifest,
  MarginNote,
  NodeMeta,
  OpenedProject,
  RecentProject,
  SceneContent,
  SearchHit,
  SnapshotMeta,
} from "@/data/types";

export interface ProjectUpdate {
  name?: string;
  features?: Manifest["features"];
  sessionGoalWords?: number;
  lastSceneId?: string;
}

export interface ProjectApi {
  recent(): Promise<RecentProject[]>;
  pickDirectory(): Promise<string | null>;
  pickSave(defaultName: string): Promise<string | null>;
  createProject(parentDir: string, name: string): Promise<OpenedProject>;
  openProject(path: string): Promise<OpenedProject>;
  updateProject(path: string, update: ProjectUpdate): Promise<Manifest>;
  readScene(path: string, id: string): Promise<SceneContent>;
  writeScene(
    path: string,
    id: string,
    body: string,
    words: number,
    yjsBase64: string | null,
    notes: MarginNote[],
    node: NodeMeta,
  ): Promise<void>;
  createNode(path: string, parentId: string | null, kind: string, title: string): Promise<NodeMeta>;
  renameNode(path: string, id: string, title: string): Promise<NodeMeta>;
  moveNode(
    path: string,
    id: string,
    parentId: string | null,
    orderedIds: string[],
  ): Promise<NodeMeta[]>;
  deleteNode(path: string, id: string): Promise<NodeMeta[]>;
  takeSnapshot(path: string, sceneId: string, label: string): Promise<SnapshotMeta>;
  readSnapshot(path: string, snapshotId: string): Promise<{ meta: SnapshotMeta; body: string }>;
  restoreSnapshot(path: string, sceneId: string, snapshotId: string): Promise<SceneContent>;
  readBook(path: string, bookId: string): Promise<BookExport>;
  backup(path: string, dest: string): Promise<void>;
  writeExportFile(dest: string, bytes: Uint8Array): Promise<void>;
  search(path: string, query: string): Promise<SearchHit[]>;
  rebuildIndex(path: string): Promise<void>;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let apiPromise: Promise<ProjectApi> | null = null;

export function projectApi(): Promise<ProjectApi> {
  if (!apiPromise) {
    apiPromise = isTauri()
      ? import("./tauri").then((mod) => mod.tauriApi)
      : import("./memory").then((mod) => mod.memoryApi);
  }
  return apiPromise;
}
