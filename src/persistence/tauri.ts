import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import Database from "@tauri-apps/plugin-sql";
import {
  deleteDocument,
  rebuildIndex,
  replaceSceneNotes,
  searchIndex,
  serializeIndexWrite,
  upsertDocument,
  type Sql,
} from "@/data/searchIndex";
import {
  libraryIndexDocument,
  type LibraryDoc,
  type LibraryDocInput,
  type LibraryDocUpdate,
} from "@/data/library";
import { searchableSceneText } from "@/data/sceneMeta";
import type { RevisionFile } from "@/data/revision";
import type { CollectionFile } from "@/data/collections";
import type { CompileFile } from "@/data/compile";
import type { DrivePaper, DrivePicked, DriveProject, DriveReport, DriveStatus } from "@/data/drive";
import type { AutoBackupSettings, BackupFile } from "@/data/autoBackup";
import { sqliteUrl } from "@/data/sqliteUrl";
import type { TrashItem } from "@/data/trash";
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
import type { WritingHistory } from "@/data/history";
import type { ReviewFile, ReviewKind } from "@/data/reviewFile";
import { normalizeBank, type IdeaBank, type SlateSession } from "@/data/slate";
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
import { decodeBase64, encodeBase64 } from "@/lib/base64";
import * as Y from "yjs";
import type { ProjectApi, ProjectUpdate } from "./api";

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
  await serializeIndexWrite(sqliteUrl(projectPath), async () => {
    const dump = await invoke<IndexDump>("scan_index", { path: projectPath });
    await rebuildIndex(await indexFor(projectPath), dump);
  });
}

export const tauriApi: ProjectApi = {
  recent: () => invoke<RecentProject[]>("recent_projects"),
  driveStatus: (path) => invoke<DriveStatus>("drive_status", { path }),
  driveConnect: () => invoke<string>("drive_connect"),
  driveDisconnect: () => invoke<void>("drive_disconnect"),
  drivePick: () => invoke<DrivePicked | null>("drive_pick"),
  driveRead: (id) => invoke<DrivePaper | null>("drive_read", { id }),
  driveChanges: (ids) => invoke<Record<string, string>>("drive_changes", { ids }),
  driveTurnOn: (path) => invoke<boolean>("drive_turn_on", { path }),
  driveUnlock: (path, secret) => invoke<void>("drive_unlock", { path, secret }),
  driveEncrypt: (path, passphrase) => invoke<string>("drive_encrypt", { path, passphrase }),
  driveDecrypt: (path) => invoke<void>("drive_decrypt", { path }),
  drivePassphrase: (path, passphrase) => invoke<string>("drive_passphrase", { path, passphrase }),
  driveTurnOff: (path) => invoke<void>("drive_turn_off", { path }),
  driveSync: (path) => invoke<DriveReport>("drive_sync", { path }),
  driveProjects: () => invoke<DriveProject[]>("drive_projects"),
  driveOpen: (folder, name, parentDir, secret) =>
    invoke<string>("drive_open", { folder, name, parentDir, secret }),
  phoneFolder: () => invoke<string>("phone_folder"),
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
  async writeScene(path, id, body, words, yjsBase64, notes, node, known) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      const kept = await invoke<SnapshotMeta | null>("write_scene", {
        path,
        id,
        body,
        words,
        yjsBase64,
        notes,
        known,
      });
      const scene = await invoke<SceneContent>("read_scene", { path, id });
      await indexScene(path, id, searchableSceneText(body, scene), words, notes, node);
      return kept;
    });
  },
  async writeSceneMeta(path, id, synopsis, status, labels) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      const scene = await invoke<SceneContent>("write_scene_meta", {
        path,
        id,
        synopsis,
        status,
        labels,
      });
      const db = await indexFor(path);
      const dump = await invoke<IndexDump>("scan_index", { path });
      const doc = dump.documents.find((item) => item.id === id);
      await upsertDocument(db, {
        id,
        kind: "scene",
        title: doc?.title ?? "",
        parentId: doc?.parentId ?? null,
        path: doc?.path ?? "",
        orderIndex: doc?.orderIndex ?? 0,
        wordCount: doc?.wordCount ?? 0,
        updatedAt: new Date().toISOString(),
        body: searchableSceneText(scene.body, scene),
      });
      return scene;
    });
  },
  readChapterBody: (path, chapterId) =>
    invoke<string>("read_chapter_body", { path, id: chapterId }),
  async writeChapterBody(path, chapterId, body) {
    const stored = await invoke<string>("write_chapter_body", { path, id: chapterId, body });
    const db = await indexFor(path);
    const dump = await invoke<IndexDump>("scan_index", { path });
    const doc = dump.documents.find((item) => item.id === chapterId);
    if (doc) {
      await upsertDocument(db, { ...doc, body: stored, updatedAt: new Date().toISOString() });
    }
    return stored;
  },
  async replaceSceneText(path, id, body, words, notes, node, label) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      const scene = await invoke<SceneContent>("replace_scene_text", {
        path,
        id,
        body,
        words,
        notes,
        label,
      });
      await indexScene(path, id, searchableSceneText(body, scene), words, notes, node);
      return scene;
    });
  },
  createNode: (path, parentId, kind, title) =>
    invoke<NodeMeta>("create_node", { path, parentId, kind, title }),
  renameNode: (path, id, title) => invoke<NodeMeta>("rename_node", { path, id, title }),
  moveNode: (path, id, parentId, orderedIds) =>
    invoke<NodeMeta[]>("move_node", { path, id, parentId, orderedIds }),
  deleteNode: (path, id) => invoke<NodeMeta[]>("delete_node", { path, id }),
  listTrash: (path) => invoke<TrashItem[]>("list_trash", { path }),
  restoreTrash: (path, trashId) => invoke<NodeMeta[]>("restore_trash", { path, trashId }),
  restoreAllTrash: (path) => invoke<NodeMeta[]>("restore_all_trash", { path }),
  takeSnapshot: (path, sceneId, label) =>
    invoke<SnapshotMeta>("take_snapshot", { path, sceneId, label }),
  snapshotText: (path, sceneId, body, label) =>
    invoke<SnapshotMeta>("snapshot_text", { path, sceneId, body, label }),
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
  readAutoBackup: (path) => invoke<AutoBackupSettings>("read_auto_backup", { path }),
  writeAutoBackup: (path, settings) =>
    invoke<AutoBackupSettings>("write_auto_backup", { path, settings }),
  runAutoBackup: (path, moment) => invoke<string | null>("run_auto_backup", { path, moment }),
  listBackups: (path) => invoke<BackupFile[]>("list_backups", { path }),
  async pickScrivener() {
    // On a Mac a Scrivener project looks like one file. On Windows and Linux it is a folder.
    const mac = navigator.userAgent.includes("Mac");
    const root = await open({
      multiple: false,
      directory: !mac,
      title: "Choose a Scrivener project (its name ends in .scriv)",
      ...(mac ? { filters: [{ name: "Scrivener project", extensions: ["scriv"] }] } : {}),
    });
    if (typeof root !== "string") return null;
    const paths = await invoke<string[]>("scrivener_files", { root });
    return new Map(
      paths.map((path) => [
        path,
        async () => {
          const data = await invoke<string>("scrivener_file", { root, path });
          return decodeBase64(data).slice().buffer;
        },
      ]),
    );
  },
  async pickBackup() {
    const result = await open({
      multiple: false,
      title: "Choose a Joy backup",
      filters: [{ name: "Joy backup", extensions: ["zip"] }],
    });
    return typeof result === "string" ? result : null;
  },
  restoreBackup: (zipPath, parentDir) => invoke<string>("restore_backup", { zipPath, parentDir }),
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
  listSceneMeta: (path) =>
    invoke<import("@/data/outline").SceneMetaCard[]>("list_scene_meta", { path }),
  loadBoard: (path) => invoke<PlotBoard>("load_board", { path }),
  writeBoard: (path, board: PlotBoard) => invoke("write_board", { path, board }),
  loadPlotTemplates: (path) => invoke<BeatTemplate[]>("load_plot_templates", { path }),
  writePlotTemplates: (path, templates: BeatTemplate[]) =>
    invoke("write_plot_templates", { path, templates }),
  loadContinuity: (path) => invoke<ContinuityState>("load_continuity", { path }),
  writeContinuity: (path, state: ContinuityState) => invoke("write_continuity", { path, state }),
  loadHistory: (path) => invoke<WritingHistory>("load_history", { path }),
  writeHistory: (path, history: WritingHistory) =>
    invoke<WritingHistory>("write_history", { path, history }),
  loadCompile: (path) => invoke<CompileFile>("load_compile", { path }),
  writeCompile: (path, file: CompileFile) => invoke<CompileFile>("write_compile", { path, file }),
  startDictation: () => invoke<void>("start_dictation"),
  markProjectOpen: (path, session) => invoke<string[]>("mark_project_open", { path, session }),
  markProjectClosed: (path, session) => invoke<void>("mark_project_closed", { path, session }),
  loadRevision: (path) => invoke<RevisionFile>("load_revision", { path }),
  writeRevision: (path, file) => invoke<RevisionFile>("write_revision", { path, file }),
  loadCollections: (path) => invoke<CollectionFile>("load_collections", { path }),
  writeCollections: (path, file: CollectionFile) =>
    invoke<CollectionFile>("write_collections", { path, file }),
  loadReview: (path, kind: ReviewKind) => invoke<ReviewFile>("load_review", { path, kind }),
  writeReview: (path, kind: ReviewKind, file: ReviewFile) =>
    invoke("write_review", { path, kind, file }),
  readRecord: (path) => invoke<string>("read_record", { path }),
  addToRecord: (path, line) => invoke<void>("add_to_record", { path, line }),
  loadSuggestions: (path) => invoke<SuggestionFile>("load_suggestions", { path }),
  writeSuggestions: (path, file: SuggestionFile) => invoke("write_suggestions", { path, file }),
  readAsset: (path, name) => invoke<string | null>("read_asset", { path, name }),
  writeAsset: (path, fileName, bytesBase64) =>
    invoke<string>("write_asset", { path, fileName, bytesBase64 }),
  listLibrary: (path) => invoke<LibraryDoc[]>("list_library", { path }),
  readLibraryDoc: (path, id) => invoke<LibraryDoc>("read_library_doc", { path, id }),
  async createLibraryDoc(path, input: LibraryDocInput) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      const created = await invoke<LibraryDoc>("create_library_doc", { path, input });
      const db = await indexFor(path);
      await upsertDocument(db, libraryIndexDocument(created));
      return created;
    });
  },
  async updateLibraryDoc(path, id, update: LibraryDocUpdate) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      const updated = await invoke<LibraryDoc>("update_library_doc", { path, id, update });
      const db = await indexFor(path);
      await upsertDocument(db, libraryIndexDocument(updated));
      return updated;
    });
  },
  async deleteLibraryDoc(path, id) {
    return serializeIndexWrite(sqliteUrl(path), async () => {
      await invoke("delete_library_doc", { path, id });
      const db = await indexFor(path);
      await deleteDocument(db, id);
    });
  },
  async search(path, query) {
    const db = await indexFor(path);
    return searchIndex(db, query);
  },
  rebuildIndex: refreshIndex,
  listSlateSessions: (path) => invoke<SlateSession[]>("list_slate_sessions", { path }),
  writeSlateSession: (path, session: SlateSession) =>
    invoke("write_slate_session", { path, session }),
  deleteSlateSession: (path, id) => invoke("delete_slate_session", { path, id }),
  async loadIdeaBank(path) {
    return normalizeBank(await invoke<unknown>("load_idea_bank", { path }));
  },
  writeIdeaBank: (path, bank: IdeaBank) => invoke("write_idea_bank", { path, bank }),
};

async function indexScene(
  path: string,
  id: string,
  body: string,
  words: number,
  notes: MarginNote[],
  node: NodeMeta,
) {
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
}
