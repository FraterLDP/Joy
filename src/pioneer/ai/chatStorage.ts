import type { AiMessage, ReplyCut } from "@/data/aiPolicy";
import { isTauri } from "@/persistence/api";

export interface Turn {
  question: string;
  selection?: string;
  selectionSceneId?: string;
  answer?: string;
  /** Set when the answer is not whole. */
  cut?: ReplyCut;
  /** Set when the writer asked for changes to a scene, not for an answer. */
  edits?: {
    sceneId: string;
    /** Where the changes wait for review. Missing when there were none. */
    suggestionId?: string;
  };
  librarySources?: { id: string; title: string }[];
  context: string;
}

export interface Conversation {
  id: string;
  title: string;
  date: string;
  turns: Turn[];
}

export function historyFor(turns: Turn[], context: string): AiMessage[] {
  return turns.flatMap((turn): AiMessage[] =>
    turn.context === context && turn.answer
      ? [
          { role: "user", content: focusedQuestion(turn) },
          { role: "assistant", content: turn.answer },
        ]
      : [],
  );
}

export function focusedQuestion(turn: Pick<Turn, "question" | "selection">) {
  return turn.selection
    ? `${turn.question}\n\nSelected passage:\n${turn.selection}`
    : turn.question;
}

/** Older projects may hold summaries with no model. Those were extracts, and are not used. */
export interface Summary {
  digest: string;
  text: string;
  /** The model that wrote it. */
  model?: string;
}

// The browser preview has no project folder. Its storage lasts only for the app session.
const previewFiles = new Map<string, Map<string, unknown>>();
function previewFolder(path: string, summaries: boolean) {
  const key = JSON.stringify([path, summaries]);
  const folder = previewFiles.get(key) ?? new Map<string, unknown>();
  previewFiles.set(key, folder);
  return folder;
}

async function file<T>(path: string, id: string, summaries: boolean, value?: T, remove = false) {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<T | null>("chat_file", { path, id, summaries, value: value ?? null, remove });
  }
  const folder = previewFolder(path, summaries);
  if (remove) folder.delete(id);
  else if (value !== undefined) folder.set(id, value);
  return (folder.get(id) as T | undefined) ?? null;
}

export async function listChats(path: string): Promise<Conversation[]> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke("list_chats", { path });
  }
  return [...previewFolder(path, false).values()] as Conversation[];
}

export const saveChat = (path: string, chat: Conversation) => file(path, chat.id, false, chat);
export const deleteChat = (path: string, id: string) => file(path, id, false, undefined, true);
export const readSummary = (path: string, id: string) => file<Summary>(path, id, true);
export const saveSummary = (path: string, id: string, summary: Summary) =>
  file(path, id, true, summary);

// Keep session-only chats apart from saved conversations, even if the preference changes.
export const privateChats = new Map<string, Conversation[]>();
