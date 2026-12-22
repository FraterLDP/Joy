import type { Pictures } from "./pictures";
export type NodeKind = "series" | "book" | "chapter" | "scene";

export interface Features {
  marginNotes: boolean;
  snapshots: boolean;
  sessionGoals: boolean;
  wordCount: boolean;
  plot: boolean;
  world: boolean;
  brainstorm: boolean;
  maps: boolean;
  timelines: boolean;
  relationships: boolean;
  secrets: boolean;
  continuity: boolean;
  focusMode: boolean;
  liveProofreading?: boolean;
  ai: boolean;
}

export interface AiContextChoice {
  bookIds: string[] | null;
  chapterIds: string[] | null;
  entryIds: string[] | null;
}

export interface ProjectAi {
  sanctuary: boolean;
  privacy: "off" | "vault" | "connected";
  preview: boolean;
  host: "" | "ollama" | "lmstudio" | "anthropic" | "openai" | "gemini";
  model: string;
  allowChatInFocus?: boolean;
  dontSaveChatHistory?: boolean;
  /** Chapters that must not be sent, even when the rest of the project is open. */
  sealedChapters?: string[];
  context: AiContextChoice;
}

export function defaultProjectAi(): ProjectAi {
  return {
    sanctuary: false,
    privacy: "off",
    preview: true,
    host: "",
    model: "",
    context: { bookIds: null, chapterIds: null, entryIds: null },
  };
}

export interface Manifest {
  formatVersion: number;
  id: string;
  name: string;
  created: string;
  updated: string;
  features: Features;
  sessionGoalWords: number;
  ai?: ProjectAi;
  dictionary?: string[];
  /** Which English spelling counts as right. Missing means either. */
  spelling?: SpellingVariety;
  /** The kind of project: see forms.ts. Missing means a novel. */
  form?: string;
}

export type SpellingVariety = "any" | "american" | "british";

export interface NodeMeta {
  id: string;
  kind: NodeKind | string;
  title: string;
  parentId: string | null;
  order: number;
  wordCount: number;
  path: string;
}

export interface MarginNote {
  id: string;
  quote: string;
  body: string;
  created: string;
}

export interface SnapshotMeta {
  id: string;
  sceneId: string;
  label: string;
  wordCount: number;
  created: string;
  group?: string | null;
}

export interface SceneContent {
  id: string;
  body: string;
  yjsBase64: string | null;
  notes: MarginNote[];
  snapshots: SnapshotMeta[];
  /** Optional. Empty when the scene file has no synopsis. Format version stays 1. */
  synopsis: string;
  status: string;
  labels: string[];
}

export interface OpenedProject {
  path: string;
  manifest: Manifest;
  nodes: NodeMeta[];
  lastSceneId: string | null;
  /** What Joy put right, or could not read, while opening the folder. */
  notices?: string[];
}

export interface IndexDocument {
  id: string;
  kind: string;
  title: string;
  parentId: string | null;
  path: string;
  orderIndex: number;
  wordCount: number;
  updatedAt: string;
  body: string;
}

export interface IndexNote {
  id: string;
  sceneId: string;
  quote: string;
  body: string;
  createdAt: string;
}

export interface IndexSnapshot {
  id: string;
  sceneId: string;
  label: string;
  path: string;
  wordCount: number;
  createdAt: string;
}

export interface IndexDump {
  documents: IndexDocument[];
  notes: IndexNote[];
  snapshots: IndexSnapshot[];
}

export interface SceneExport {
  title: string;
  body: string;
  notes?: MarginNote[];
}

export interface ChapterExport {
  title: string;
  synopsis: string;
  scenes: SceneExport[];
}

export interface BookExport {
  title: string;
  chapters: ChapterExport[];
  /** The pictures the scenes use. Filled in just before an export. */
  pictures?: Pictures;
}

export interface RecentProject {
  path: string;
  name: string;
  opened: string;
}

export interface SearchHit {
  id: string;
  kind: string;
  title: string;
  parentId: string | null;
  snippet: string;
  label?: string;
}

export const defaultFeatures = (): Features => ({
  marginNotes: true,
  snapshots: true,
  sessionGoals: true,
  wordCount: true,
  plot: true,
  world: true,
  brainstorm: true,
  maps: true,
  timelines: true,
  relationships: true,
  secrets: true,
  continuity: true,
  focusMode: true,
  liveProofreading: true,
  ai: false,
});
