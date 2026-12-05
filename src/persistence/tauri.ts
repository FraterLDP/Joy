import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import Database from "@tauri-apps/plugin-sql";
import {
  rebuildIndex,
  replaceSceneNotes,
  searchIndex,
  upsertDocument,
  type Sql,
} from "@/data/searchIndex";
import { sqliteUrl } from "@/data/sqliteUrl";
import type {
  BookExport,
  IndexDump,
  Manifest,
  MarginNote,
  NodeMeta,
  OpenedProject,
  RecentProject,
  SceneContent,
  SnapshotMeta,
} from "@/data/types";
import { encodeBase64 } from "@/lib/base64";
import type { ProjectApi, ProjectUpdate } from "./api";

const pools = new Map<string, Promise<Sql>>();

function pluginSql(database: Database): Sql {
  return {
    exec(sql) {
      return database.execute(sql).then(() => undefined);
    },
    run(sql, params = []) {
      return database.execute(sql, params).then(() => undefined);
    },
    all<T>(sql: string, params: Array<string | number | null> = []) {
      return database.select<T[]>(sql, params);
    },
  };
}

function indexFor(projectPath: string): Promise<Sql> {
  let pending = pools.get(projectPath);
  if (!pending) {
    pending = Database.load(sqliteUrl(projectPath))
      .then(pluginSql)
      .catch((error: unknown) => {
        pools.delete(projectPath);
        throw error;
      });
    pools.set(projectPath, pending);
  }
  return pending;
}

async function refreshIndex(projectPath: string): Promise<void> {
  const dump = await invoke<IndexDump>("scan_index", { path: projectPath });
  const db = await indexFor(projectPath);
  await rebuildIndex(db, dump);
}

export const tauriApi: ProjectApi = {
  recent: () => invoke<RecentProject[]>("recent_projects"),
  async pickDirectory() {
    const result = await open({ directory: true, multiple: false, title: "Choose a folder" });
    return typeof result === "string" ? result : null;
  },
  async pickSave(defaultName) {
    const result = await save({ defaultPath: defaultName, title: "Save" });
    return result;
  },
  async createProject(parentDir, name) {
    const opened = await invoke<OpenedProject>("create_project", { parentDir, name });
    await refreshIndex(opened.path);
    return opened;
  },
  async openProject(path) {
    const opened = await invoke<OpenedProject>("open_project", { path });
    await refreshIndex(opened.path);
    return opened;
  },
  updateProject: (path, update: ProjectUpdate) =>
    invoke<Manifest>("update_project", { path, update }),
  readScene: (path, id) => invoke<SceneContent>("read_scene", { path, id }),
  async writeScene(path, id, body, words, yjsBase64, notes, node) {
    await invoke("write_scene", { path, id, body, words, yjsBase64, notes });
    const db = await indexFor(path);
    await upsertDocument(db, {
      id,
      kind: "scene",
      title: node.title,
      parentId: node.parentId,
      path: node.path,
      orderIndex: node.order,
      wordCount: words,
      updatedAt: new Date().toISOString(),
      body,
    });
    await replaceSceneNotes(
      db,
      id,
      notes.map((note: MarginNote) => ({
        id: note.id,
        sceneId: id,
        quote: note.quote,
        body: note.body,
        createdAt: note.created,
      })),
    );
  },
  createNode: (path, parentId, kind, title) =>
    invoke<NodeMeta>("create_node", { path, parentId, kind, title }),
  renameNode: (path, id, title) => invoke<NodeMeta>("rename_node", { path, id, title }),
  moveNode: (path, id, parentId, orderedIds) =>
    invoke<NodeMeta[]>("move_node", { path, id, parentId, orderedIds }),
  deleteNode: (path, id) => invoke<NodeMeta[]>("delete_node", { path, id }),
  takeSnapshot: (path, sceneId, label) =>
    invoke<SnapshotMeta>("take_snapshot", { path, sceneId, label }),
  readSnapshot: (path, snapshotId) =>
    invoke<{ meta: SnapshotMeta; body: string }>("read_snapshot", { path, snapshotId }),
  restoreSnapshot: (path, sceneId, snapshotId) =>
    invoke<SceneContent>("restore_snapshot", { path, sceneId, snapshotId }),
  readBook: (path, bookId) => invoke<BookExport>("read_book", { path, bookId }),
  backup: (path, dest) => invoke("backup_project", { path, destPath: dest }),
  async writeExportFile(dest, bytes) {
    await invoke("write_export_file", { destPath: dest, bytesBase64: encodeBase64(bytes) });
  },
  async search(path, query) {
    const db = await indexFor(path);
    return searchIndex(db, query);
  },
  rebuildIndex: refreshIndex,
};
