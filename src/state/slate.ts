import { create } from "zustand";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import { cutNote, type AiReply } from "@/data/aiPolicy";
import {
  PULL_APART_PURPOSE,
  PULL_APART_SYSTEM,
  addIdeas,
  addStar,
  canonEntryFor,
  emptyBank,
  makeIdea,
  markPlaced,
  newSession,
  parsePulledIdeas,
  plotCardFor,
  pullApartQuestion,
  removeIdea,
  removeStar,
  sceneBodyFor,
  sessionWords,
  sortSessions,
  updateIdea,
  type IdeaBank,
  type IdeaKind,
  type IdeaPlacement,
  type SlateIdea,
  type SlateSession,
  type SlateSprint,
} from "@/data/slate";
import { defaultProjectAi, type ProjectAi } from "@/data/types";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { chunkSizeFor } from "./canonFill";
import { measure } from "@/data/aiRecord";
import { record } from "@/state/aiRecord";
import { useProject } from "./project";
import { useWorld } from "./world";

export type SlateView = "session" | "bank";

export type SendChoice =
  | { target: "scene"; bookId: string; chapterId: string | null }
  | { target: "plot"; plotlineId: string | null; chapterId: string | null }
  | { target: "canon"; entryType: string };

export interface PullPlan {
  sessionId: string;
  sessionTitle: string;
  parts: string[];
  question: string;
  system: string;
  host: string;
  model: string;
  scopeKey: string;
}

interface SlateState {
  path: string | null;
  sessions: SlateSession[];
  bank: IdeaBank;
  activeId: string | null;
  view: SlateView;
  error: string | null;
  note: string;
  /** Sessions with edits not yet written. */
  pending: Record<string, true>;
  pull: {
    phase: "idle" | "running" | "done" | "stopped" | "failed";
    message: string;
    done: number;
    total: number;
  };
  plan: PullPlan | null;
  controller: AbortController | null;
  load: (path: string) => Promise<void>;
  setView: (view: SlateView) => void;
  open: (id: string) => void;
  start: () => SlateSession | null;
  edit: (id: string, body: string) => void;
  rename: (id: string, title: string) => void;
  star: (id: string, quote: string) => void;
  unstar: (id: string, starId: string) => void;
  recordSprint: (id: string, sprint: SlateSprint) => void;
  removeSession: (id: string) => Promise<void>;
  flush: () => Promise<void>;
  /** Drops Blank Slate from memory after a flush. Sessions on disk stay. */
  clear: () => void;
  bankIdea: (input: {
    kind?: IdeaKind;
    title?: string;
    body: string;
    sessionId?: string | null;
    source?: SlateIdea["source"];
  }) => Promise<SlateIdea | null>;
  saveIdea: (idea: SlateIdea) => Promise<void>;
  dropIdea: (id: string) => Promise<void>;
  sendIdea: (id: string, choice: SendChoice) => Promise<IdeaPlacement | null>;
  planPull: (sessionId: string) => Promise<void>;
  cancelPull: () => void;
  runPull: () => Promise<void>;
  stopPull: () => void;
  clearNote: () => void;
}

const SAVE_DELAY = 600;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let writes: Promise<void> = Promise.resolve();

function now(): string {
  return new Date().toISOString();
}

function projectAi(): ProjectAi {
  return useProject.getState().opened?.manifest.ai ?? defaultProjectAi();
}

/** Writes go one at a time, so a slow save never lands after a newer one. */
function queue(task: () => Promise<void>): Promise<void> {
  writes = writes.then(task, task);
  return writes;
}

/** Split a long session into parts at paragraph breaks. */
export function partsFor(text: string, maxChars: number): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars) return [trimmed];
  const parts: string[] = [];
  let current = "";
  for (const paragraph of trimmed.split(/\n{2,}/)) {
    const next = current ? `${current}\n\n${paragraph}` : paragraph;
    if (next.length > maxChars && current) {
      parts.push(current);
      current = paragraph;
    } else {
      current = next;
    }
    while (current.length > maxChars) {
      parts.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

/** Say why pulling apart is off, and where to change it. */
export function pullBlockedReason(ai: ProjectAi, reason: string): string {
  if (ai.sanctuary) return "This book is set to Never use AI, so Pull it apart is off.";
  if (ai.privacy === "off")
    return "AI is off for this book. Turn it on in Settings, under AI, to pull a session apart.";
  return reason;
}

function scopeKey(sessionId: string, body: string) {
  const opened = useProject.getState().opened;
  return JSON.stringify([opened?.path, opened?.manifest.id, opened?.manifest.ai, sessionId, body]);
}

export const useSlate = create<SlateState>((set, get) => {
  function session(id: string) {
    return get().sessions.find((item) => item.id === id) ?? null;
  }

  function replace(next: SlateSession) {
    set({ sessions: get().sessions.map((item) => (item.id === next.id ? next : item)) });
  }

  async function write(id: string) {
    const path = get().path;
    timers.delete(id);
    await queue(async () => {
      const current = session(id);
      if (!path || !current || get().path !== path) return;
      // An empty session that was never written is not worth a file.
      if (!current.body.trim() && current.stars.length === 0 && current.sprints.length === 0) {
        const pending = { ...get().pending };
        delete pending[id];
        set({ pending });
        return;
      }
      try {
        await (await projectApi()).writeSlateSession(path, current);
        const pending = { ...get().pending };
        // Only clear the mark if nothing changed while the write was running.
        if (session(id) === current) delete pending[id];
        set({ pending, error: null });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    });
  }

  function schedule(id: string, delay = SAVE_DELAY) {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    set({ pending: { ...get().pending, [id]: true } });
    timers.set(
      id,
      setTimeout(() => void write(id), delay),
    );
  }

  async function writeBank(bank: IdeaBank) {
    const path = get().path;
    if (!path) return;
    set({ bank });
    await queue(async () => {
      try {
        await (await projectApi()).writeIdeaBank(path, bank);
        set({ error: null });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    });
  }

  return {
    path: null,
    sessions: [],
    bank: emptyBank(),
    activeId: null,
    view: "session",
    error: null,
    note: "",
    pending: {},
    pull: { phase: "idle", message: "", done: 0, total: 0 },
    plan: null,
    controller: null,

    async load(path) {
      await get().flush();
      get().controller?.abort();
      try {
        const api = await projectApi();
        const [sessions, bank] = await Promise.all([
          api.listSlateSessions(path),
          api.loadIdeaBank(path),
        ]);
        const sorted = sortSessions(sessions);
        const keep = get().path === path ? get().activeId : null;
        set({
          path,
          sessions: sorted,
          bank,
          activeId:
            keep && sorted.some((item) => item.id === keep) ? keep : (sorted[0]?.id ?? null),
          error: null,
          note: "",
          pending: {},
          plan: null,
          controller: null,
          pull: { phase: "idle", message: "", done: 0, total: 0 },
        });
      } catch (error) {
        set({ path, sessions: [], bank: emptyBank(), activeId: null, error: errorMessage(error) });
      }
    },

    setView(view) {
      set({ view });
    },

    open(id) {
      void get().flush();
      set({ activeId: id, view: "session", note: "" });
    },

    start() {
      if (!get().path) return null;
      void get().flush();
      const created = newSession(crypto.randomUUID(), new Date());
      set({
        sessions: [created, ...get().sessions],
        activeId: created.id,
        view: "session",
        note: "",
      });
      return created;
    },

    edit(id, body) {
      const current = session(id);
      if (!current || current.body === body) return;
      replace({ ...current, body, words: sessionWords(body), updated: now() });
      schedule(id);
    },

    rename(id, title) {
      const current = session(id);
      const trimmed = title.trim();
      if (!current || !trimmed || trimmed === current.title) return;
      replace({ ...current, title: trimmed, updated: now() });
      schedule(id, 0);
    },

    star(id, quote) {
      const current = session(id);
      if (!current) return;
      const next = addStar(current, quote, crypto.randomUUID(), now());
      if (next === current) return;
      replace(next);
      schedule(id, 0);
    },

    unstar(id, starId) {
      const current = session(id);
      if (!current) return;
      replace(removeStar(current, starId));
      schedule(id, 0);
    },

    recordSprint(id, sprint) {
      const current = session(id);
      if (!current) return;
      replace({ ...current, sprints: [...current.sprints, sprint] });
      schedule(id, 0);
    },

    async removeSession(id) {
      const path = get().path;
      if (!path) return;
      const timer = timers.get(id);
      if (timer) clearTimeout(timer);
      timers.delete(id);
      try {
        await queue(async () => {
          await (await projectApi()).deleteSlateSession(path, id);
        });
        const sessions = get().sessions.filter((item) => item.id !== id);
        const pending = { ...get().pending };
        delete pending[id];
        set({
          sessions,
          pending,
          activeId: get().activeId === id ? (sessions[0]?.id ?? null) : get().activeId,
          error: null,
        });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },

    async flush() {
      const ids = [...timers.keys()];
      for (const id of ids) {
        const timer = timers.get(id);
        if (timer) clearTimeout(timer);
      }
      await Promise.all(ids.map((id) => write(id)));
      await writes;
    },

    clear() {
      get().controller?.abort();
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      set({
        path: null,
        sessions: [],
        bank: emptyBank(),
        activeId: null,
        view: "session",
        error: null,
        note: "",
        pending: {},
        pull: { phase: "idle", message: "", done: 0, total: 0 },
        plan: null,
        controller: null,
      });
    },

    async bankIdea(input) {
      if (!get().path) return null;
      const idea = makeIdea(input, crypto.randomUUID(), now());
      const { bank, added } = addIdeas(get().bank, [idea]);
      if (added === 0) {
        set({ note: "That idea is already in the bank." });
        return null;
      }
      await writeBank(bank);
      set({ note: `Added "${idea.title}" to the idea bank.` });
      return idea;
    },

    async saveIdea(idea) {
      await writeBank(updateIdea(get().bank, { ...idea, updated: now() }));
    },

    async dropIdea(id) {
      await writeBank(removeIdea(get().bank, id));
    },

    async sendIdea(id, choice) {
      const path = get().path;
      const idea = get().bank.ideas.find((item) => item.id === id);
      const opened = useProject.getState().opened;
      if (!path || !idea || !opened || opened.path !== path) return null;
      try {
        const api = await projectApi();
        let placement: IdeaPlacement;
        if (choice.target === "scene") {
          const book = opened.nodes.find(
            (node) => node.id === choice.bookId && node.kind === "book",
          );
          if (!book) throw new Error("That book is no longer in the project.");
          let nodes = [...opened.nodes];
          let chapter = choice.chapterId
            ? nodes.find((node) => node.id === choice.chapterId && node.parentId === book.id)
            : undefined;
          if (choice.chapterId && !chapter)
            throw new Error("That chapter is no longer in the book.");
          if (!chapter) {
            chapter = await api.createNode(path, book.id, "chapter", "From Blank Slate");
            nodes = [...nodes, chapter];
          }
          const created = await api.createNode(
            path,
            chapter.id,
            "scene",
            idea.title || "New scene",
          );
          const body = sceneBodyFor(idea);
          const words = countWords(body);
          await api.writeScene(path, created.id, body, words, null, [], created);
          nodes = [...nodes, { ...created, wordCount: words }];
          useProject.getState().setNodes(nodes);
          const world = useWorld.getState();
          if (world.path === path) {
            useWorld.setState({
              prose: [
                ...world.prose,
                { id: created.id, title: created.title, kind: "scene", body },
              ],
            });
          }
          placement = {
            target: "scene",
            targetId: created.id,
            label: `${created.title} in ${chapter.title}, ${book.title}`,
            at: now(),
          };
        } else if (choice.target === "plot") {
          const board = await api.loadBoard(path);
          const chapter = choice.chapterId
            ? opened.nodes.find((node) => node.id === choice.chapterId && node.kind === "chapter")
            : undefined;
          if (choice.chapterId && !chapter)
            throw new Error("That chapter is no longer in the project.");
          const made = plotCardFor(
            idea,
            board,
            choice.plotlineId,
            chapter?.id ?? null,
            crypto.randomUUID(),
          );
          await api.writeBoard(path, made.board);
          const line = made.board.plotlines.find((item) => item.id === made.card.plotlineId);
          placement = {
            target: "plot",
            targetId: made.card.id,
            label: `Plot card on ${line?.name ?? "the board"}${chapter ? `, ${chapter.title}` : ""}`,
            at: now(),
          };
        } else {
          const world = useWorld.getState();
          if (world.path !== path) await world.load(path);
          const templates = useWorld.getState().bundle.templates;
          const entry = canonEntryFor(
            idea,
            choice.entryType,
            templates,
            crypto.randomUUID(),
            now(),
          );
          await useWorld.getState().saveEntry(entry);
          const failed = useWorld.getState().error;
          if (failed) throw new Error(failed);
          placement = {
            target: "canon",
            targetId: entry.id,
            label: `Canon card "${entry.title}"`,
            at: now(),
          };
        }
        if (idea.source === "ai") {
          const scene = choice.target === "scene";
          void record(path, {
            kind: "accepted",
            what: scene ? "scene-new" : choice.target === "plot" ? "plot-card" : "canon",
            changes: 1,
            ...(scene ? { place: idea.title || "New scene" } : {}),
            ...measure("", scene ? sceneBodyFor(idea) : ""),
          });
        }
        const current = get().bank.ideas.find((item) => item.id === id) ?? idea;
        await writeBank(updateIdea(get().bank, markPlaced(current, placement)));
        set({ note: `Sent "${idea.title}" to ${placement.label}. The session is unchanged.` });
        return placement;
      } catch (error) {
        set({ error: errorMessage(error) });
        return null;
      }
    },

    async planPull(sessionId) {
      if (get().pull.phase === "running") return;
      const current = session(sessionId);
      if (!current) return;
      const ai = projectAi();
      set({ note: "", error: null, plan: null });
      const question = pullApartQuestion();
      // Ask the gate first, so a sealed or AI-off project never prepares a send.
      const gate = prepareAsk({
        purpose: PULL_APART_PURPOSE,
        question,
        entries: [],
        scenes: [],
        sanctuary: ai.sanctuary,
        privacy: ai.privacy,
        preview: ai.preview,
        confirmed: false,
        sealedChapterIds: ai.sealedChapters ?? [],
      }).gate;
      if (gate.action === "block") {
        set({
          pull: { phase: "idle", message: pullBlockedReason(ai, gate.reason), done: 0, total: 0 },
        });
        return;
      }
      if (!ai.model || !ai.host) {
        set({
          pull: {
            phase: "idle",
            message: "Choose a model in Settings, under AI, before pulling a session apart.",
            done: 0,
            total: 0,
          },
        });
        return;
      }
      await get().flush();
      const parts = partsFor(current.body, chunkSizeFor(ai.host));
      if (parts.length === 0) {
        set({ pull: { phase: "idle", message: "Write something first.", done: 0, total: 0 } });
        return;
      }
      set({
        plan: {
          sessionId,
          sessionTitle: current.title,
          parts,
          question,
          system: PULL_APART_SYSTEM,
          host: ai.host,
          model: ai.model,
          scopeKey: scopeKey(sessionId, current.body),
        },
        pull: { phase: "idle", message: "", done: 0, total: parts.length },
      });
      // With the preview turned off in Settings, the writer has already chosen to skip it.
      if (gate.action === "send") await get().runPull();
    },

    cancelPull() {
      set({ plan: null });
    },

    async runPull() {
      const plan = get().plan;
      if (!plan || get().pull.phase === "running") return;
      const ai = projectAi();
      const controller = new AbortController();
      const total = plan.parts.length;
      set({ controller, pull: { phase: "running", message: "", done: 0, total } });
      const finish = (phase: SlateState["pull"]["phase"], message: string, done: number) => {
        if (get().controller !== controller) return;
        set({ controller: null, plan: null, pull: { phase, message, done, total } });
      };
      const stale = () => {
        const current = session(plan.sessionId);
        return !current || scopeKey(plan.sessionId, current.body) !== plan.scopeKey;
      };
      const local = ai.host === "ollama" || ai.host === "lmstudio";
      const cloud = ai.host === "openai" || ai.host === "anthropic" || ai.host === "gemini";
      if (!(ai.privacy === "vault" && local) && !(ai.privacy === "connected" && cloud)) {
        finish("failed", "Choose a model host that matches the project's AI privacy setting.", 0);
        return;
      }
      let apiKey: string | null;
      try {
        apiKey = local ? null : (currentKey(ai.host) ?? (await rememberKey(ai.host)));
      } catch {
        finish(
          "failed",
          "Joy could not read your API key. Check the key in AI settings and retry.",
          0,
        );
        return;
      }
      let done = 0;
      let added = 0;
      const problems: string[] = [];
      for (const [index, text] of plan.parts.entries()) {
        if (controller.signal.aborted) break;
        if (stale()) {
          finish(
            "stopped",
            "The session or AI settings changed. Review a new preview before continuing.",
            done,
          );
          return;
        }
        // The gate is asked again for every part, so turning on Sanctuary mid-run stops it.
        const now_ = projectAi();
        const label =
          total === 1 ? plan.sessionTitle : `${plan.sessionTitle}, part ${index + 1} of ${total}`;
        const prepared = prepareAsk({
          purpose: PULL_APART_PURPOSE,
          question: plan.question,
          entries: [],
          scenes: [{ id: plan.sessionId, title: label, body: text }],
          sanctuary: now_.sanctuary,
          privacy: now_.privacy,
          preview: now_.preview,
          confirmed: true,
          sealedChapterIds: now_.sealedChapters ?? [],
        });
        if (prepared.gate.action === "block") {
          finish("stopped", pullBlockedReason(now_, prepared.gate.reason), done);
          return;
        }
        const packet: AiPacket = {
          ...prepared.packet,
          system: plan.system,
          maxTokens: 2048,
          json: true,
          contextTokens: local ? 16_384 : undefined,
        };
        let reply: AiReply;
        try {
          reply = await sendPacket(packet, {
            host: now_.host,
            model: now_.model,
            apiKey,
            signal: controller.signal,
          });
        } catch (error) {
          if (controller.signal.aborted) break;
          finish(
            "failed",
            `Stopped at part ${index + 1}. ${errorMessage(error)}${added ? ` ${added} ideas were added before that.` : ""}`,
            done,
          );
          return;
        }
        if (get().controller !== controller) return;
        const parsed = parsePulledIdeas(reply.text);
        if (reply.cut)
          problems.push(`Part ${index + 1}: ${cutNote(reply.cut)} Some ideas may be missing.`);
        else if (parsed.problem) problems.push(parsed.problem);
        const stamp = now();
        const ideas = parsed.ideas.map((item) =>
          makeIdea(
            {
              kind: item.kind,
              title: item.title,
              body: item.body,
              sessionId: plan.sessionId,
              source: "ai",
            },
            crypto.randomUUID(),
            stamp,
          ),
        );
        const merged = addIdeas(get().bank, ideas);
        added += merged.added;
        if (merged.added) await writeBank(merged.bank);
        done += 1;
        set({ pull: { phase: "running", message: "", done, total } });
      }
      const stopped = controller.signal.aborted;
      const counted = `${added} ${added === 1 ? "idea" : "ideas"}`;
      finish(
        stopped ? "stopped" : "done",
        stopped
          ? `Stopped. ${counted} went into the idea bank.`
          : `Added ${counted} to the idea bank. Drop any you don't want; the session itself is unchanged.${problems.length ? ` ${problems.join(" ")}` : ""}`,
        done,
      );
    },

    stopPull() {
      get().controller?.abort();
    },

    clearNote() {
      set({ note: "" });
    },
  };
});
