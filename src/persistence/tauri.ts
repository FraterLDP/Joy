import { invoke as rawInvoke } from "@tauri-apps/api/core";
import { prepareLocation, afterWrite, coordinated, locationFor } from "@/mobile/locations";
import { collectConflicts } from "@/data/sync/conflicts";
import { useConflicts } from "@/state/conflicts";
import type { InvokeArgs } from "@tauri-apps/api/core";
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
import type { ContinuityState } from "@/data/continuityState";
import type { SuggestionFile } from "@/data/suggestions";
import type { BeatTemplate, PlotBoard } from "@/data/plot";
import type {
  CanonEntry,
  CustomTemplate,
  MapImage,
  ProseDoc,
  StoryCalendar,
  StoryGraph,
  StoryMap,
  Timeline,
  WorldBundle,
} from "@/data/worldTypes";
import { encodeBase64 } from "@/lib/base64";
import * as Y from "yjs";
import type { ProjectApi, ProjectUpdate } from "./api";

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const path = String(args?.path ?? args?.parentDir ?? "");
  const writing =
    /^(write_|create_|rename_node|delete_|move_node|update_project|restore_|take_snapshot|snapshot_)/.test(
      command,
    );
  const action = () => rawInvoke<T>(command, args as InvokeArgs);
  const result = path ? await coordinated(path, writing, action) : await action();
  if (writing && path) await afterWrite(path);
  return result;
}
const pools = new Map<string, Promise<Sql>>();

function yjsForText(text: string): string {
  const doc = new Y.Doc();
  doc.getText("body").insert(0, text);
  return encodeBase64(Y.encodeStateAsUpdate(doc));
}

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
    const url =
      locationFor(projectPath).kind === "icloud"
        ? crypto.subtle
            .digest("SHA-256", new TextEncoder().encode(projectPath))
            .then(
              (hash) =>
                "sqlite:joy-" +
                Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("") +
                ".sqlite",
            )
        : Promise.resolve(sqliteUrl(projectPath));
    pending = url
      .then((name) => Database.load(name))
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
    await prepareLocation(path);
    useConflicts.setState({
      path,
      items: await coordinated(path, true, () => collectConflicts(path)),
    });
    const opened = await invoke<OpenedProject>("open_project", { path });
    await refreshIndex(opened.path);
    return opened;
  },
  updateProject: (path, update: ProjectUpdate) =>
    invoke<Manifest>("update_project", { path, update }),
  readScene: (path, id) => invoke<SceneContent>("read_scene", { path, id }),
  async writeScene(path, id, body, words, yjsBase64, notes, node, guard) {
    await invoke("write_scene", { path, id, body, words, yjsBase64, notes, guard });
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
  snapshotChapter: (path, chapterId, label) =>
    invoke<SnapshotMeta[]>("snapshot_chapter", { path, chapterId, label }),
  snapshotProject: (path, label) => invoke<SnapshotMeta[]>("snapshot_project", { path, label }),
  deleteSnapshot: (path, snapshotId) => invoke("delete_snapshot", { path, snapshotId }),
  readSnapshot: (path, snapshotId) =>
    invoke<{ meta: SnapshotMeta; body: string }>("read_snapshot", { path, snapshotId }),
  restoreSnapshot: (path, sceneId, snapshotId) =>
    invoke<SceneContent>("restore_snapshot", { path, sceneId, snapshotId }),
  readBook: (path, bookId) => invoke<BookExport>("read_book", { path, bookId }),
  backup: (path, dest) => invoke("backup_project", { path, destPath: dest }),
  async writeExportFile(dest, bytes) {
    await invoke("write_export_file", { destPath: dest, bytesBase64: encodeBase64(bytes) });
  },
  loadWorld: (path) => invoke<WorldBundle>("load_world", { path }),
  writeEntry: (path, entry: CanonEntry) =>
    invoke("write_entry", { path, entry, yjsBase64: yjsForText(entry.body) }),
  deleteEntry: (path, id) => invoke("delete_entry", { path, id }),
  writeTemplates: (path, templates: CustomTemplate[]) =>
    invoke("write_templates", { path, templates }),
  writeMap: (path, map: StoryMap) => invoke("write_map", { path, map }),
  deleteMap: (path, id) => invoke("delete_map", { path, id }),
  writeMapImage: (path, id, fileName, bytesBase64) =>
    invoke<string>("write_map_image", { path, id, fileName, bytesBase64 }),
  readMapImage: (path, id) => invoke<MapImage | null>("read_map_image", { path, id }),
  writeCalendar: (path, calendar: StoryCalendar) => invoke("write_calendar", { path, calendar }),
  deleteCalendar: (path, id) => invoke("delete_calendar", { path, id }),
  writeTimeline: (path, timeline: Timeline) => invoke("write_timeline", { path, timeline }),
  deleteTimeline: (path, id) => invoke("delete_timeline", { path, id }),
  writeGraph: (path, graph: StoryGraph) => invoke("write_graph", { path, graph }),
  deleteGraph: (path, id) => invoke("delete_graph", { path, id }),
  listProse: (path) => invoke<ProseDoc[]>("list_prose", { path }),
  loadBoard: (path) => invoke<PlotBoard>("load_board", { path }),
  writeBoard: (path, board: PlotBoard) => invoke("write_board", { path, board }),
  loadPlotTemplates: (path) => invoke<BeatTemplate[]>("load_plot_templates", { path }),
  writePlotTemplates: (path, templates: BeatTemplate[]) =>
    invoke("write_plot_templates", { path, templates }),
  loadContinuity: (path) => invoke<ContinuityState>("load_continuity", { path }),
  writeContinuity: (path, state: ContinuityState) => invoke("write_continuity", { path, state }),
  loadSuggestions: (path) => invoke<SuggestionFile>("load_suggestions", { path }),
  writeSuggestions: (path, file: SuggestionFile) => invoke("write_suggestions", { path, file }),
  writeAsset: (path, fileName, bytesBase64) =>
    invoke<string>("write_asset", { path, fileName, bytesBase64 }),
  async search(path, query) {
    const db = await indexFor(path);
    return searchIndex(db, query);
  },
  rebuildIndex: refreshIndex,
};
