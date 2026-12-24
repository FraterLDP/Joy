import type { DrivePaper, DrivePicked, DriveProject, DriveReport, DriveStatus } from "@/data/drive";
import type { TrashItem } from "@/data/trash";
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
import type { RevisionFile } from "@/data/revision";
import type { CollectionFile } from "@/data/collections";
import type { CompileFile } from "@/data/compile";
import type { AutoBackupSettings, BackupFile } from "@/data/autoBackup";
import type { WritingHistory } from "@/data/history";
import type { BeatTemplate, PlotBoard } from "@/data/plot";
import type { ContinuityState } from "@/data/continuityState";
import type { ReviewFile, ReviewKind } from "@/data/reviewFile";
import type { LibraryDoc, LibraryDocInput, LibraryDocUpdate } from "@/data/library";
import type { IdeaBank, SlateSession } from "@/data/slate";
import type { ProjectFiles } from "@/data/scrivener";
import type { SuggestionFile } from "@/data/suggestions";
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

/** The writer's own Google Drive. See `src-tauri/src/drive`. */
export interface DriveApi {
  driveStatus(path: string | null): Promise<DriveStatus>;
  /** Opens the browser to sign in, and gives back the account's address. */
  driveConnect(): Promise<string>;
  driveDisconnect(): Promise<void>;
  /** Opens Google's page for choosing files. Null when the writer closed it. */
  drivePick(): Promise<DrivePicked | null>;
  /** Reads a chosen file. Null when it is not in Drive any more. */
  driveRead(id: string): Promise<DrivePaper | null>;
  /** When each chosen file last changed. One that is gone is left out. */
  driveChanges(ids: string[]): Promise<Record<string, string>>;
  /** True when the copy in Drive is encrypted, and `driveUnlock` must open it first. */
  driveTurnOn(path: string): Promise<boolean>;
  /** Opens an encrypted project here with its passphrase or recovery code. */
  driveUnlock(path: string, secret: string): Promise<void>;
  /** Moves the project to encrypted files. Gives back the recovery code, which is shown once. */
  driveEncrypt(path: string, passphrase: string): Promise<string>;
  driveDecrypt(path: string): Promise<void>;
  /** Changes the passphrase. Gives back a new recovery code. */
  drivePassphrase(path: string, passphrase: string): Promise<string>;
  driveTurnOff(path: string): Promise<void>;
  driveSync(path: string): Promise<DriveReport>;
  driveProjects(): Promise<DriveProject[]>;
  /** Copies a project from Drive into a folder here, and gives back where it is. */
  driveOpen(
    folder: string,
    name: string,
    parentDir: string,
    secret: string | null,
  ): Promise<string>;
}

export interface ProjectUpdate {
  name?: string;
  features?: Manifest["features"];
  sessionGoalWords?: number;
  lastSceneId?: string;
  ai?: Manifest["ai"];
  dictionary?: string[];
  spelling?: Manifest["spelling"];
  form?: string;
}

export interface ProjectApi extends DriveApi {
  /** The files of a Scrivener project the writer picks, or null when they pick nothing. */
  pickScrivener(): Promise<ProjectFiles | null>;
  recent(): Promise<RecentProject[]>;
  pickDirectory(): Promise<string | null>;
  /** Where the phone app keeps its projects. */
  phoneFolder(): Promise<string>;
  pickSave(defaultName: string): Promise<string | null>;
  createProject(parentDir: string, name: string): Promise<OpenedProject>;
  openProject(path: string): Promise<OpenedProject>;
  updateProject(path: string, update: ProjectUpdate): Promise<Manifest>;
  readScene(path: string, id: string): Promise<SceneContent>;
  /**
   * `known` holds the bodies the editor believes are on disk. If the file holds other text, it was
   * changed outside Joy: that text is kept as a version first, and the version is returned.
   */
  writeScene(
    path: string,
    id: string,
    body: string,
    words: number,
    yjsBase64: string | null,
    notes: MarginNote[],
    node: NodeMeta,
    known?: string[],
  ): Promise<SnapshotMeta | null>;
  writeSceneMeta(
    path: string,
    id: string,
    synopsis: string,
    status: string,
    labels: string[],
  ): Promise<SceneContent>;
  readChapterBody(path: string, chapterId: string): Promise<string>;
  writeChapterBody(path: string, chapterId: string, body: string): Promise<string>;
  /**
   * Replaces a scene's text from outside the editor (an accepted revision). Takes a
   * snapshot labelled `label` first and drops the editor state so the editor reloads
   * from the new text.
   */
  replaceSceneText(
    path: string,
    id: string,
    body: string,
    words: number,
    notes: MarginNote[],
    node: NodeMeta,
    label: string,
  ): Promise<SceneContent>;
  createNode(path: string, parentId: string | null, kind: string, title: string): Promise<NodeMeta>;
  renameNode(path: string, id: string, title: string): Promise<NodeMeta>;
  moveNode(
    path: string,
    id: string,
    parentId: string | null,
    orderedIds: string[],
  ): Promise<NodeMeta[]>;
  deleteNode(path: string, id: string): Promise<NodeMeta[]>;
  listTrash(path: string): Promise<TrashItem[]>;
  restoreTrash(path: string, trashId: string): Promise<NodeMeta[]>;
  restoreAllTrash(path: string): Promise<NodeMeta[]>;
  takeSnapshot(path: string, sceneId: string, label: string): Promise<SnapshotMeta>;
  /** Keeps text that is not the scene's current body as one of its versions. */
  snapshotText(path: string, sceneId: string, body: string, label: string): Promise<SnapshotMeta>;
  snapshotChapter(path: string, chapterId: string, label: string): Promise<SnapshotMeta[]>;
  snapshotProject(path: string, label: string): Promise<SnapshotMeta[]>;
  deleteSnapshot(path: string, snapshotId: string): Promise<void>;
  readSnapshot(path: string, snapshotId: string): Promise<{ meta: SnapshotMeta; body: string }>;
  restoreSnapshot(path: string, sceneId: string, snapshotId: string): Promise<SceneContent>;
  readBook(path: string, bookId: string): Promise<BookExport>;
  backup(path: string, dest: string): Promise<void>;
  readAutoBackup(path: string): Promise<AutoBackupSettings>;
  writeAutoBackup(path: string, settings: AutoBackupSettings): Promise<AutoBackupSettings>;
  runAutoBackup(path: string, moment: "open" | "close"): Promise<string | null>;
  /** This project's automatic backups, newest first. */
  listBackups(path: string): Promise<BackupFile[]>;
  pickBackup(): Promise<string | null>;
  /** Unpacks a backup as a new project in a folder and gives back its path. */
  restoreBackup(zipPath: string, parentDir: string): Promise<string>;
  writeExportFile(dest: string, bytes: Uint8Array): Promise<void>;
  search(path: string, query: string): Promise<SearchHit[]>;
  rebuildIndex(path: string): Promise<void>;
  loadWorld(path: string): Promise<WorldBundle>;
  writeEntry(path: string, entry: CanonEntry): Promise<void>;
  deleteEntry(path: string, id: string): Promise<void>;
  writeTemplates(path: string, templates: CustomTemplate[]): Promise<void>;
  writeMap(path: string, map: StoryMap): Promise<void>;
  deleteMap(path: string, id: string): Promise<void>;
  writeMapImage(path: string, id: string, fileName: string, bytesBase64: string): Promise<string>;
  readMapImage(path: string, id: string): Promise<MapImage | null>;
  writeCalendar(path: string, calendar: StoryCalendar): Promise<void>;
  deleteCalendar(path: string, id: string): Promise<void>;
  writeTimeline(path: string, timeline: Timeline): Promise<void>;
  deleteTimeline(path: string, id: string): Promise<void>;
  writeGraph(path: string, graph: StoryGraph): Promise<void>;
  deleteGraph(path: string, id: string): Promise<void>;
  listProse(path: string): Promise<ProseDoc[]>;
  listSceneMeta(path: string): Promise<import("@/data/outline").SceneMetaCard[]>;
  loadBoard(path: string): Promise<PlotBoard>;
  writeBoard(path: string, board: PlotBoard): Promise<void>;
  loadPlotTemplates(path: string): Promise<BeatTemplate[]>;
  writePlotTemplates(path: string, templates: BeatTemplate[]): Promise<void>;
  loadContinuity(path: string): Promise<ContinuityState>;
  writeContinuity(path: string, state: ContinuityState): Promise<void>;
  loadHistory(path: string): Promise<WritingHistory>;
  writeHistory(path: string, history: WritingHistory): Promise<WritingHistory>;
  /** Compile presets and front and back pages. Missing file means no choices. */
  loadCompile(path: string): Promise<CompileFile>;
  writeCompile(path: string, file: CompileFile): Promise<CompileFile>;
  /** Named lists of scenes. Missing file means none. */
  /** Opens the computer's own dictation over the page. */
  startDictation(): Promise<void>;
  /** Marks this window as open, and names the other computers that have the project open. */
  markProjectOpen(path: string, session: string): Promise<string[]>;
  markProjectClosed(path: string, session: string): Promise<void>;
  loadRevision(path: string): Promise<RevisionFile>;
  writeRevision(path: string, file: RevisionFile): Promise<RevisionFile>;
  loadCollections(path: string): Promise<CollectionFile>;
  writeCollections(path: string, file: CollectionFile): Promise<CollectionFile>;
  /** Unaccepted Fill from book cards (`canon`) or plot drafts (`plot`). */
  loadReview(path: string, kind: ReviewKind): Promise<ReviewFile>;
  writeReview(path: string, kind: ReviewKind, file: ReviewFile): Promise<void>;
  /** The dated record of help given with the book: one JSON object on each line. */
  readRecord(path: string): Promise<string>;
  addToRecord(path: string, line: string): Promise<void>;
  loadSuggestions(path: string): Promise<SuggestionFile>;
  writeSuggestions(path: string, file: SuggestionFile): Promise<void>;
  /** A picture from the project, or null when it is not there. */
  readAsset(path: string, name: string): Promise<string | null>;
  writeAsset(path: string, fileName: string, bytesBase64: string): Promise<string>;
  listLibrary(path: string): Promise<LibraryDoc[]>;
  readLibraryDoc(path: string, id: string): Promise<LibraryDoc>;
  createLibraryDoc(path: string, input: LibraryDocInput): Promise<LibraryDoc>;
  updateLibraryDoc(path: string, id: string, update: LibraryDocUpdate): Promise<LibraryDoc>;
  deleteLibraryDoc(path: string, id: string): Promise<void>;
  /** Blank Slate sessions, newest first. They sit outside every series. */
  listSlateSessions(path: string): Promise<SlateSession[]>;
  writeSlateSession(path: string, session: SlateSession): Promise<void>;
  deleteSlateSession(path: string, id: string): Promise<void>;
  loadIdeaBank(path: string): Promise<IdeaBank>;
  writeIdeaBank(path: string, bank: IdeaBank): Promise<void>;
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
