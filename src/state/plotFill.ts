import { create } from "zustand";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import { cutNote, selectById, type AiReply } from "@/data/aiPolicy";
import { chaptersInOrder, chunkChapters, chunkLabel, type ChapterText } from "@/data/canonFill";
import type { Plotline } from "@/data/plot";
import {
  PLOT_FILL_SYSTEM,
  mergePlotProposals,
  parsePlotProposals,
  plotFillQuestion,
  type PlotProposal,
} from "@/data/plotFill";
import { defaultProjectAi, type ProjectAi } from "@/data/types";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { normalizePlotProposals } from "@/data/reviewFile";
import { chunkSizeFor, type FillPhase } from "./canonFill";
import { useProject } from "./project";

export const PLOT_FILL_PURPOSE = "Draft plot cards";

export interface PlotFillPlan {
  bookId: string;
  scopeKey: string;
  chunks: ReturnType<typeof chunkChapters>;
  question: string;
  system: string;
  host: string;
  model: string;
  fallbackLine: string;
  /** Chapters left out because the model is not allowed to see them. */
  hidden: number;
}

interface PlotFillState {
  forPath: string | null;
  phase: Exclude<FillPhase, "scanning">;
  proposals: PlotProposal[];
  problems: string[];
  message: string;
  progress: { done: number; total: number; label: string };
  plan: PlotFillPlan | null;
  controller: AbortController | null;
  planAi: (bookId: string, plotlines: Plotline[]) => Promise<void>;
  cancelPlan: () => void;
  runAi: () => Promise<void>;
  stop: () => void;
  update: (key: string, next: PlotProposal) => void;
  remove: (keys: string[]) => void;
  clear: () => void;
  reset: (path: string | null) => void;
  /** Reads drafted cards saved in the project folder. */
  load: (path: string) => Promise<void>;
}

function projectAi(): ProjectAi {
  return useProject.getState().opened?.manifest.ai ?? defaultProjectAi();
}

/** Anything that would change what is sent: the project, its AI settings and its tree. */
function scopeKey(question: string) {
  const opened = useProject.getState().opened;
  return JSON.stringify([
    opened?.path,
    opened?.manifest.id,
    opened?.manifest.ai,
    question,
    opened?.nodes.map(({ id, parentId }) => [id, parentId]),
  ]);
}

async function loadChapters(bookId: string): Promise<ChapterText[]> {
  const opened = useProject.getState().opened;
  if (!opened) return [];
  const prose = await (await projectApi()).listProse(opened.path);
  const bodies = new Map(
    prose.filter((doc) => doc.kind === "scene").map((doc) => [doc.id, doc.body]),
  );
  return chaptersInOrder(opened.nodes, bodies, bookId);
}

/** Say why drafting is off in the words of the plot desk, and where to change it. */
export function blockedReason(ai: ProjectAi, reason: string): string {
  if (ai.sanctuary) return "Sanctuary seals this project, so drafting cards with AI is off.";
  if (ai.privacy === "off")
    return "AI is off for this project. Turn on Vault or Connected in Settings, under AI, to draft cards from chapters.";
  return reason;
}

export const usePlotFill = create<PlotFillState>((set, get) => {
  let epoch = 0;
  function commit(proposals: PlotProposal[], extra: Partial<PlotFillState> = {}) {
    epoch += 1;
    set({ proposals, ...extra });
    const path = get().forPath ?? useProject.getState().opened?.path ?? null;
    if (!path) return Promise.resolve();
    return projectApi().then((api) => api.writeReview(path, "plot", { proposals }));
  }

  return {
    forPath: null,
    phase: "idle",
    proposals: [],
    problems: [],
    message: "",
    progress: { done: 0, total: 0, label: "" },
    plan: null,
    controller: null,

    async planAi(bookId, plotlines) {
      if (get().phase === "running") return;
      const ai = projectAi();
      const opened = useProject.getState().opened;
      if (!opened) return;
      set({ message: "", problems: [], forPath: opened.path, plan: null });
      const question = plotFillQuestion(plotlines);
      const key = scopeKey(question);
      // Ask the gate first, so a sealed or AI-off project never reads its chapters for a send.
      const gate = prepareAsk({
        purpose: PLOT_FILL_PURPOSE,
        question,
        entries: [],
        scenes: [],
        sanctuary: ai.sanctuary,
        privacy: ai.privacy,
        preview: ai.preview,
        confirmed: false,
      }).gate;
      if (gate.action === "block") {
        set({ message: blockedReason(ai, gate.reason) });
        return;
      }
      if (!ai.model || !ai.host) {
        set({
          message: "Choose a model in Settings, under AI, before drafting cards from chapters.",
        });
        return;
      }
      try {
        const all = await loadChapters(bookId);
        if (key !== scopeKey(question)) return;
        if (all.length === 0) {
          set({ message: "There are no chapters with text in that book yet." });
          return;
        }
        const bookAllowed =
          selectById(
            opened.nodes.filter((node) => node.kind === "book" && node.id === bookId),
            ai.context.bookIds,
          ).length > 0;
        const allowed = bookAllowed
          ? selectById(
              all.map((chapter) => ({ ...chapter, id: chapter.chapterId })),
              ai.context.chapterIds,
            )
          : [];
        const chapters = allowed.filter(
          (chapter) => !(ai.sealedChapters ?? []).includes(chapter.id),
        );
        if (allowed.length > 0 && chapters.length === 0) {
          set({
            message: `Sanctuary seals ${allowed[0]?.chapterTitle ?? "that chapter"}. That chapter is not sent.`,
          });
          return;
        }
        if (chapters.length === 0) {
          set({
            message:
              "The model is not allowed to see these chapters. Change that in Settings, under AI, What the model can see.",
          });
          return;
        }
        const plan: PlotFillPlan = {
          bookId,
          scopeKey: key,
          chunks: chunkChapters(chapters, chunkSizeFor(ai.host)),
          question,
          system: PLOT_FILL_SYSTEM,
          host: ai.host,
          model: ai.model,
          fallbackLine: plotlines[0]?.name ?? "Main",
          hidden: all.length - chapters.length,
        };
        set({ plan });
        if (gate.action === "send") await get().runAi();
      } catch (error) {
        set({ message: errorMessage(error) });
      }
    },

    cancelPlan() {
      set({ plan: null });
    },

    async runAi() {
      const plan = get().plan;
      if (!plan || get().phase === "running") return;
      const ai = projectAi();
      const controller = new AbortController();
      set({
        phase: "running",
        controller,
        problems: [],
        message: "",
        progress: { done: 0, total: plan.chunks.length, label: "" },
      });
      const stale = () => {
        if (plan.scopeKey === scopeKey(plan.question)) return false;
        if (get().controller === controller) {
          set({
            phase: "stopped",
            controller: null,
            plan: null,
            message: "Project or AI settings changed. Review a new preview before continuing.",
          });
        }
        return true;
      };
      if (stale()) return;
      const local = ai.host === "ollama" || ai.host === "lmstudio";
      const cloud = ai.host === "openai" || ai.host === "anthropic" || ai.host === "gemini";
      if (!(ai.privacy === "vault" && local) && !(ai.privacy === "connected" && cloud)) {
        set({
          phase: "failed",
          controller: null,
          plan: null,
          message: "Choose a model host that matches the project's AI privacy setting.",
        });
        return;
      }
      let apiKey: string | null;
      try {
        apiKey = local ? null : (currentKey(ai.host) ?? (await rememberKey(ai.host)));
      } catch {
        if (get().controller !== controller) return;
        set({
          phase: "failed",
          controller: null,
          plan: null,
          message: "Joy could not read your API key. Check the key in AI settings and retry.",
        });
        return;
      }
      let done = 0;
      for (const chunk of plan.chunks) {
        if (controller.signal.aborted) break;
        if (stale()) return;
        const label = chunkLabel(chunk);
        set({ progress: { done, total: plan.chunks.length, label } });
        // The gate is asked again for every chapter, so turning on Sanctuary mid-run stops it.
        const now = projectAi();
        const prepared = prepareAsk({
          purpose: PLOT_FILL_PURPOSE,
          question: plan.question,
          entries: [],
          scenes: [
            { id: chunk.chapterId, title: label, body: chunk.text, chapterId: chunk.chapterId },
          ],
          sanctuary: now.sanctuary,
          privacy: now.privacy,
          preview: now.preview,
          confirmed: true,
          sealedChapterIds: now.sealedChapters ?? [],
        });
        if (prepared.gate.action === "block") {
          set({ phase: "stopped", controller: null, message: prepared.gate.reason, plan: null });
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
            host: now.host,
            model: now.model,
            apiKey,
            signal: controller.signal,
          });
        } catch (error) {
          if (get().controller !== controller) return;
          if (controller.signal.aborted) break;
          set({
            phase: "failed",
            controller: null,
            plan: null,
            message: `Stopped at ${label}. ${errorMessage(error)} The cards drafted so far are below.`,
          });
          return;
        }
        if (get().controller !== controller) return;
        if (stale()) return;
        const parsed = parsePlotProposals(reply.text, chunk, plan.fallbackLine);
        const problem = reply.cut
          ? `${cutNote(reply.cut)} Some cards may be missing.`
          : parsed.problem;
        if (problem) set({ problems: [...get().problems, `${label}: ${problem}`] });
        done += 1;
        await commit(mergePlotProposals(get().proposals, parsed.proposals), {
          progress: { done, total: plan.chunks.length, label },
        });
      }
      if (get().controller !== controller) return;
      const stopped = controller.signal.aborted;
      set({
        phase: stopped ? "stopped" : "done",
        controller: null,
        plan: null,
        message: stopped
          ? `Stopped after ${done} of ${plan.chunks.length} parts. The cards drafted so far are below.`
          : `Read ${plan.chunks.length} ${plan.chunks.length === 1 ? "part" : "parts"}. Nothing is on the board until you accept it.`,
      });
    },

    stop() {
      get().controller?.abort();
    },

    update(key, next) {
      void commit(get().proposals.map((item) => (item.key === key ? next : item)));
    },

    remove(keys) {
      const drop = new Set(keys);
      return commit(get().proposals.filter((item) => !drop.has(item.key)));
    },

    clear() {
      if (get().phase === "running") return;
      void commit([], { problems: [], message: "", phase: "idle" });
    },

    reset(path) {
      epoch += 1;
      get().controller?.abort();
      set({
        forPath: path,
        phase: "idle",
        proposals: [],
        problems: [],
        message: "",
        progress: { done: 0, total: 0, label: "" },
        plan: null,
        controller: null,
      });
    },

    async load(path) {
      const seen = epoch;
      const file = await (await projectApi()).loadReview(path, "plot");
      if (seen !== epoch) return;
      if (useProject.getState().opened?.path !== path) return;
      set({ forPath: path, proposals: normalizePlotProposals(file.proposals) });
    },
  };
});
