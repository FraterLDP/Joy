import type { NodeMeta } from "./types";

export type PrivacyLevel = "off" | "vault" | "connected";
export type AiHost = "" | "ollama" | "lmstudio" | "anthropic" | "openai" | "gemini";

export interface AiCitation {
  id: string;
  title: string;
  kind?: "entry" | "scene" | "library";
}

export interface AiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AiPacket {
  history?: AiMessage[];
  purpose: string;
  prompt: string;
  sentText: string;
  citations: AiCitation[];
  /** Replaces the default instruction to the model. Shown in the send preview. */
  system?: string;
  /** Longest answer to allow, in tokens. */
  maxTokens?: number;
  /** Ask a local model for a JSON answer. */
  json?: boolean;
  /** Context window to ask a local model for, in tokens. */
  contextTokens?: number;
}

export interface SendOptions {
  host: AiHost;
  model: string;
  apiKey: string | null;
  signal?: AbortSignal;
  /** Asks for the reply as it is written. Called with all the text so far. */
  onText?: (text: string) => void;
}

/** Why a reply is not whole: out of room, lost connection, declined partway, or stopped by the writer. */
export type ReplyCut = "length" | "dropped" | "declined" | "stopped";

export interface AiReply {
  text: string;
  cut?: ReplyCut;
}

export function cutNote(cut: ReplyCut): string {
  return {
    length: "This reply was cut short. The model ran out of room.",
    dropped: "This reply was cut short. The connection was lost.",
    declined: "The provider ended this reply early under its own rules.",
    stopped: "You stopped this reply.",
  }[cut];
}

export interface AiGateInput {
  edition: "classic" | "pioneer";
  sanctuary: boolean;
  privacy: PrivacyLevel;
  preview: boolean;
  confirmed: boolean;
  scenes?: { id: string; title: string; chapterId?: string }[];
  sealedChapterIds?: string[];
}

export type AiGate =
  { action: "block"; reason: string } | { action: "preview" } | { action: "send" };

export interface ContextChoice {
  bookIds: string[] | null;
  chapterIds: string[] | null;
  entryIds: string[] | null;
}

export interface PacketSource {
  purpose: string;
  question: string;
  entries: { id: string; title: string; entryType: string; body: string }[];
  scenes: { id: string; title: string; body: string; chapterId?: string }[];
  library?: { id: string; title: string; body: string }[];
}

export function gateAi(input: AiGateInput): AiGate {
  if (input.edition === "classic") {
    return { action: "block", reason: "This build has no AI. Nothing is sent." };
  }
  if (input.sanctuary) {
    return { action: "block", reason: "This book is set to Never use AI. Nothing is sent." };
  }
  const sealedChapter = sealedScene(input.scenes ?? [], input.sealedChapterIds);
  if (sealedChapter) {
    return {
      action: "block",
      reason: `${sealedChapter} is set to Never use AI. That chapter is not sent.`,
    };
  }
  if (input.privacy === "off") {
    return { action: "block", reason: "AI is off for this project." };
  }
  if (input.preview && !input.confirmed) return { action: "preview" };
  return { action: "send" };
}

export function shouldSend(gate: AiGate): boolean {
  return gate.action === "send";
}

export function selectById<T extends { id: string }>(items: T[], ids: string[] | null): T[] {
  if (ids === null) return items;
  const allowed = new Set(ids);
  return items.filter((item) => allowed.has(item.id));
}

export function sceneAllowed(
  nodes: ReadonlyMap<string, NodeMeta>,
  id: string,
  context: ContextChoice,
) {
  const scene = nodes.get(id);
  const chapter = nodes.get(scene?.parentId ?? "");
  const book = nodes.get(chapter?.parentId ?? "");
  return (
    scene?.kind === "scene" &&
    chapter?.kind === "chapter" &&
    book?.kind === "book" &&
    (context.bookIds === null || context.bookIds.includes(book.id)) &&
    (context.chapterIds === null || context.chapterIds.includes(chapter.id))
  );
}

export function buildPacket(source: PacketSource): AiPacket {
  const entries = source.entries.map(
    (entry) => `Entry: ${entry.title} (${entry.entryType}, ${entry.id})\n${entry.body}`,
  );
  const scenes = source.scenes.map((scene) => `Scene: ${scene.title} (${scene.id})\n${scene.body}`);
  const library = (source.library ?? []).map(
    (doc) => `Library: ${doc.title} (${doc.id})\n${doc.body}`,
  );
  const seenLibrary = new Set<string>();
  const libraryCitations: AiCitation[] = [];
  for (const doc of source.library ?? []) {
    if (seenLibrary.has(doc.id)) continue;
    seenLibrary.add(doc.id);
    libraryCitations.push({ id: doc.id, title: doc.title, kind: "library" });
  }
  return {
    purpose: source.purpose,
    prompt: source.question,
    sentText: [...entries, ...scenes, ...library].join("\n\n"),
    citations: [
      ...source.entries.map((entry) => ({ id: entry.id, title: entry.title })),
      ...source.scenes.map((scene) => ({ id: scene.id, title: scene.title })),
      ...libraryCitations,
    ],
  };
}

export interface SavedAi {
  sanctuary: boolean;
  privacy: PrivacyLevel;
  preview: boolean;
  host: AiHost;
  model: string;
  allowChatInFocus?: boolean;
  dontSaveChatHistory?: boolean;
  sealedChapters?: string[];
  context: ContextChoice;
}

export interface AskInput extends PacketSource {
  edition: "classic" | "pioneer";
  sanctuary: boolean;
  privacy: PrivacyLevel;
  preview: boolean;
  confirmed: boolean;
  sealedChapterIds?: string[];
}

export function prepareAsk(input: AskInput): { gate: AiGate; packet: AiPacket } {
  return {
    gate: gateAi({
      edition: input.edition,
      sanctuary: input.sanctuary,
      privacy: input.privacy,
      preview: input.preview,
      confirmed: input.confirmed,
      scenes: input.scenes,
      sealedChapterIds: input.sealedChapterIds,
    }),
    packet: buildPacket(input),
  };
}

/** A scene or a chapter id in this request that Sanctuary has sealed. */
export function sealedScene(
  scenes: { id: string; title: string; chapterId?: string }[],
  sealedChapterIds: string[] | undefined,
): string | null {
  const sealed = new Set(sealedChapterIds ?? []);
  if (!sealed.size) return null;
  for (const scene of scenes) {
    if ((scene.chapterId && sealed.has(scene.chapterId)) || sealed.has(scene.id))
      return scene.title;
  }
  return null;
}

export function packetTouchesSeal(
  nodes: { id: string; kind: string; parentId: string | null }[],
  citations: { id: string }[],
  sealedChapterIds: string[] | undefined,
): boolean {
  const sealed = new Set(sealedChapterIds ?? []);
  if (!sealed.size) return false;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return citations.some((citation) => {
    if (sealed.has(citation.id)) return true;
    const node = byId.get(citation.id);
    return Boolean(node?.kind === "scene" && node.parentId && sealed.has(node.parentId));
  });
}

export function savedAi(ai: SavedAi): SavedAi {
  return {
    sanctuary: ai.sanctuary,
    privacy: ai.privacy,
    preview: ai.preview,
    host: ai.host,
    model: ai.model,
    context: ai.context,
    allowChatInFocus: ai.allowChatInFocus,
    dontSaveChatHistory: ai.dontSaveChatHistory,
    sealedChapters: ai.sealedChapters,
  };
}
