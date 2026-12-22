import { create } from "zustand";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import { cutNote, selectById, type AiReply } from "@/data/aiPolicy";
import {
  FILL_SYSTEM,
  applyToEntry,
  chaptersInOrder,
  chunkChapters,
  chunkLabel,
  dismissName,
  entryFromProposal,
  fillQuestion,
  matchExisting,
  mergeProposals,
  parseProposals,
  restoreDismissed,
  proposalsFromReading,
  withoutDismissed,
  type ChapterText,
  type FillChunk,
  type Proposal,
} from "@/data/canonFill";
import {
  mergeSuggestedLinks,
  readManuscript,
  type KnownName,
  type SuggestedLink,
} from "@/data/extract";
import { normalizeCanonProposals, normalizeLinks } from "@/data/reviewFile";
import { graphWithLink } from "@/data/suggestedLinks";
import { defaultProjectAi, type ProjectAi } from "@/data/types";
import type { CanonEntry } from "@/data/worldTypes";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { recordHere } from "@/state/aiRecord";
import { useProject } from "./project";
import { useWorld } from "./world";

export type FillPhase = "idle" | "scanning" | "running" | "done" | "stopped" | "failed";

export interface FillPlan {
  bookId: string | null;
  scopeKey: string;
  chunks: FillChunk[];
  question: string;
  system: string;
  host: string;
  model: string;
  /** Chapters left out because the model is not allowed to see them. */
  hidden: number;
}

interface FillState {
  /** The project these proposals came from. */
  forPath: string | null;
  phase: FillPhase;
  mode: "names" | "ai" | null;
  proposals: Proposal[];
  /** People who share scenes often enough to suggest a bond. Not written until accepted. */
  links: SuggestedLink[];
  dismissed: string[];
  problems: string[];
  message: string;
  progress: { done: number; total: number; label: string };
  plan: FillPlan | null;
  controller: AbortController | null;
  loadDismissed: () => Promise<void>;
  /** Reads cards saved in the project folder. Switching projects does not drop them. */
  load: (path: string) => Promise<void>;
  scanNames: (bookId: string | null) => Promise<void>;
  planAi: (bookId: string | null) => Promise<void>;
  cancelPlan: () => void;
  runAi: () => Promise<void>;
  stop: () => void;
  update: (key: string, next: Proposal) => void;
  accept: (proposal: Proposal) => Promise<void>;
  acceptType: (entryType: string) => Promise<void>;
  mergeInto: (proposal: Proposal, entryId: string) => Promise<void>;
  reject: (proposal: Proposal) => Promise<void>;
  restore: (names: string[]) => Promise<void>;
  /** Adds a word to the stop-list stored with the project. */
  addStop: (name: string) => Promise<void>;
  /** Drops a card that was accepted from Import, without putting the name on the stop-list. */
  dropName: (name: string) => Promise<void>;
  /** Puts an import or a scan into the persisted review list. */
  offer: (found: Proposal[], links: SuggestedLink[]) => Promise<void>;
  acceptLink: (link: SuggestedLink) => Promise<void>;
  rejectLink: (link: SuggestedLink) => Promise<void>;
  clear: () => void;
  reset: (path: string | null) => void;
}

/** Parts sent to a model on this computer are smaller, because local context windows are. */
export function chunkSizeFor(host: string): number {
  return host === "anthropic" || host === "openai" || host === "gemini" ? 40_000 : 10_000;
}

function projectPath(): string | null {
  return useProject.getState().opened?.path ?? null;
}

function projectAi(): ProjectAi {
  return useProject.getState().opened?.manifest.ai ?? defaultProjectAi();
}

function fillPrompt(ai: ProjectAi, path: string | undefined) {
  const world = useWorld.getState();
  const bundle = world.path === path ? world.bundle : null;
  const visible = selectById(bundle?.entries ?? [], ai.context.entryIds).filter(
    (entry) => !entry.secret,
  );
  return fillQuestion(bundle?.templates ?? [], knownNames(visible));
}

function fillScopeKey() {
  const opened = useProject.getState().opened;
  return JSON.stringify([
    opened?.path,
    opened?.manifest.id,
    opened?.manifest.ai,
    fillPrompt(opened?.manifest.ai ?? defaultProjectAi(), opened?.path),
    opened?.nodes.map(({ id, parentId }) => [id, parentId]),
  ]);
}

async function loadChapters(bookId: string | null): Promise<ChapterText[]> {
  const opened = useProject.getState().opened;
  if (!opened) return [];
  // Read the scenes fresh: chapters added by Import are not in the world desk's copy yet.
  const prose = await (await projectApi()).listProse(opened.path);
  const bodies = new Map(
    prose.filter((doc) => doc.kind === "scene").map((doc) => [doc.id, doc.body]),
  );
  return chaptersInOrder(opened.nodes, bodies, bookId);
}

function knownNames(entries: CanonEntry[]): KnownName[] {
  return entries.map((entry) => ({ id: entry.id, name: entry.title, aliases: entry.aliases }));
}

function tidy(proposals: Proposal[], dismissed: string[]): Proposal[] {
  return matchExisting(withoutDismissed(proposals, dismissed), useWorld.getState().bundle.entries);
}

async function writeDismissed(next: string[]) {
  const path = projectPath();
  if (!path) return;
  const api = await projectApi();
  const state = await api.loadContinuity(path);
  await api.writeContinuity(path, { ...state, dismissed: next });
}

export const useCanonFill = create<FillState>((set, get) => {
  let epoch = 0;
  function commit(proposals: Proposal[], extra: Partial<FillState> = {}) {
    epoch += 1;
    const links = extra.links ?? get().links ?? [];
    set({ proposals, links, ...extra });
    const path = get().forPath ?? projectPath();
    if (!path) return Promise.resolve();
    return projectApi().then((api) => api.writeReview(path, "canon", { proposals, links }));
  }

  return {
    forPath: null,
    phase: "idle",
    mode: null,
    proposals: [],
    links: [],
    dismissed: [],
    problems: [],
    message: "",
    progress: { done: 0, total: 0, label: "" },
    plan: null,
    controller: null,

    async loadDismissed() {
      const path = projectPath();
      if (!path) return;
      const state = await (await projectApi()).loadContinuity(path);
      set({ dismissed: state.dismissed });
    },

    async scanNames(bookId) {
      if (get().phase === "running") return;
      set({ phase: "scanning", mode: "names", message: "", problems: [], forPath: projectPath() });
      try {
        await get().loadDismissed();
        const chapters = await loadChapters(bookId);
        if (chapters.length === 0) {
          set({ phase: "idle", message: "There are no chapters with text in that book yet." });
          return;
        }
        const { entries, templates } = useWorld.getState().bundle;
        const reading = readManuscript(
          chapters.map((chapter) => ({ title: chapter.chapterTitle, body: chapter.text })),
          knownNames(entries),
          get().dismissed,
        );
        const found = proposalsFromReading(reading, templates);
        const proposals = tidy(mergeProposals(get().proposals, found), get().dismissed);
        await commit(proposals, {
          links: mergeSuggestedLinks(get().links, reading.links),
          phase: "done",
          message: `Read ${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"} and found ${found.length} ${found.length === 1 ? "card" : "cards"}.`,
        });
      } catch (error) {
        set({ phase: "failed", message: errorMessage(error) });
      }
    },

    async planAi(bookId) {
      if (get().phase === "running") return;
      const ai = projectAi();
      const opened = useProject.getState().opened;
      if (!opened) return;
      const scopeKey = fillScopeKey();
      set({ message: "", problems: [], forPath: opened.path, plan: null });
      try {
        await get().loadDismissed();
        const all = await loadChapters(bookId);
        if (scopeKey !== fillScopeKey()) return;
        if (all.length === 0) {
          set({ message: "There are no chapters with text in that book yet." });
          return;
        }
        const books = new Set(
          selectById(
            opened.nodes.filter((node) => node.kind === "book"),
            ai.context.bookIds,
          ).map((book) => book.id),
        );
        const allowed = selectById(
          all
            .filter((chapter) => books.has(chapter.bookId))
            .map((chapter) => ({
              ...chapter,
              id: chapter.chapterId,
            })),
          ai.context.chapterIds,
        );
        const chapters = allowed.filter(
          (chapter) => !(ai.sealedChapters ?? []).includes(chapter.id),
        );
        if (allowed.length > 0 && chapters.length === 0) {
          set({
            message: `${allowed[0]?.chapterTitle ?? "That chapter"} is set to Never use AI. It is not sent.`,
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
        const question = fillPrompt(ai, opened.path);
        const chunks = chunkChapters(chapters, chunkSizeFor(ai.host));
        const plan: FillPlan = {
          bookId,
          scopeKey,
          chunks,
          question,
          system: FILL_SYSTEM,
          host: ai.host,
          model: ai.model,
          hidden: all.length - chapters.length,
        };
        const gate = prepareAsk({
          purpose: "Fill canon cards",
          question,
          entries: [],
          scenes: chapters.map((chapter) => ({
            id: chapter.chapterId,
            title: chapter.chapterTitle,
            body: "",
            chapterId: chapter.chapterId,
          })),
          sanctuary: ai.sanctuary,
          privacy: ai.privacy,
          preview: ai.preview,
          confirmed: false,
          sealedChapterIds: ai.sealedChapters ?? [],
        }).gate;
        if (gate.action === "block") {
          set({ message: gate.reason });
          return;
        }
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
        mode: "ai",
        controller,
        problems: [],
        message: "",
        progress: { done: 0, total: plan.chunks.length, label: "" },
      });
      const stale = () => {
        if (plan.scopeKey === fillScopeKey()) return false;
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
        // The gate is asked again for every part, so turning on Sanctuary mid-run stops it.
        const now = projectAi();
        const prepared = prepareAsk({
          purpose: "Fill canon cards",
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
          maxTokens: 4096,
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
            message: `Stopped at ${label}. ${errorMessage(error)} The cards found so far are below.`,
          });
          return;
        }
        if (get().controller !== controller) return;
        if (stale()) return;
        const parsed = parseProposals(
          reply.text,
          useWorld.getState().bundle.templates,
          chunk.chapterTitle,
        );
        const problem = reply.cut
          ? `${cutNote(reply.cut)} Some cards may be missing.`
          : parsed.problem;
        if (problem) set({ problems: [...get().problems, `${label}: ${problem}`] });
        done += 1;
        await commit(tidy(mergeProposals(get().proposals, parsed.proposals), get().dismissed), {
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
          ? `Stopped after ${done} of ${plan.chunks.length} parts. The cards found so far are below.`
          : `Read ${plan.chunks.length} ${plan.chunks.length === 1 ? "part" : "parts"}. Nothing is in the canon until you accept it.`,
      });
    },

    stop() {
      get().controller?.abort();
    },

    update(key, next) {
      void commit(
        tidy(
          get().proposals.map((item) => (item.key === key ? next : item)),
          get().dismissed,
        ),
      );
    },

    async accept(proposal) {
      const world = useWorld.getState();
      const now = new Date().toISOString();
      const existing = world.bundle.entries.find((entry) => entry.id === proposal.existingId);
      const entry = existing
        ? applyToEntry(existing, proposal, now)
        : entryFromProposal(proposal, world.bundle.templates, crypto.randomUUID(), now);
      await world.saveEntry(entry);
      // A card with a line from the book came from Joy's own rules, not from a model.
      if (!proposal.sample)
        recordHere({
          kind: "accepted",
          what: "canon",
          changes: 1,
          added: 0,
          removed: 0,
          sentences: 0,
        });
      await commit(
        tidy(
          get().proposals.filter((item) => item.key !== proposal.key),
          get().dismissed,
        ),
      );
    },

    async acceptType(entryType) {
      const path = projectPath();
      if (!path) return;
      const api = await projectApi();
      const batch = get().proposals.filter((item) => item.entryType === entryType);
      const entries = [...useWorld.getState().bundle.entries];
      const templates = useWorld.getState().bundle.templates;
      const now = new Date().toISOString();
      const accepted = new Set<string>();
      try {
        for (const proposal of matchExisting(batch, entries)) {
          const index = entries.findIndex((entry) => entry.id === proposal.existingId);
          const entry =
            index >= 0
              ? applyToEntry(entries[index]!, proposal, now)
              : entryFromProposal(proposal, templates, crypto.randomUUID(), now);
          await api.writeEntry(path, entry);
          if (index >= 0) entries[index] = entry;
          else entries.push(entry);
          accepted.add(proposal.key);
        }
      } catch (error) {
        set({ message: errorMessage(error) });
      }
      await useWorld.getState().load(path);
      const changes = batch.filter((item) => accepted.has(item.key) && !item.sample).length;
      if (changes)
        recordHere({
          kind: "accepted",
          what: "canon",
          changes,
          added: 0,
          removed: 0,
          sentences: 0,
        });
      await commit(
        tidy(
          get().proposals.filter((item) => !accepted.has(item.key)),
          get().dismissed,
        ),
      );
    },

    async mergeInto(proposal, entryId) {
      const world = useWorld.getState();
      const target = world.bundle.entries.find((entry) => entry.id === entryId);
      if (!target) return;
      await world.saveEntry(applyToEntry(target, proposal, new Date().toISOString()));
      await commit(
        tidy(
          get().proposals.filter((item) => item.key !== proposal.key),
          get().dismissed,
        ),
      );
    },

    async reject(proposal) {
      const dismissed = dismissName(get().dismissed, proposal.name);
      await writeDismissed(dismissed);
      await commit(
        get().proposals.filter((item) => item.key !== proposal.key),
        { dismissed },
      );
    },

    async restore(names) {
      const dismissed = restoreDismissed(get().dismissed, names);
      await writeDismissed(dismissed);
      set({ dismissed });
    },

    async addStop(name) {
      const trimmed = name.trim();
      if (!trimmed) return;
      const dismissed = dismissName(get().dismissed, trimmed);
      await writeDismissed(dismissed);
      const key = trimmed.toLowerCase();
      await commit(
        get().proposals.filter(
          (item) =>
            item.name.toLowerCase() !== key &&
            !item.aliases.some((alias) => alias.toLowerCase() === key),
        ),
        { dismissed },
      );
    },

    async dropName(name) {
      const key = name.toLowerCase();
      await commit(get().proposals.filter((item) => item.name.toLowerCase() !== key));
    },

    async offer(found, links) {
      const path = projectPath();
      if (!path) return;
      set({ forPath: path });
      const proposals = tidy(mergeProposals(get().proposals, found), get().dismissed);
      await commit(proposals, {
        links: mergeSuggestedLinks(get().links, links),
        phase: "done",
        mode: "names",
      });
    },

    async acceptLink(link) {
      const entries = useWorld.getState().bundle.entries;
      const match = (name: string) =>
        entries.find(
          (entry) =>
            entry.title.toLowerCase() === name.toLowerCase() ||
            entry.aliases.some((alias) => alias.toLowerCase() === name.toLowerCase()),
        );
      const left = match(link.left);
      const right = match(link.right);
      if (!left || !right) {
        set({
          message: `Accept ${link.left} and ${link.right} as cards before linking them.`,
        });
        return;
      }
      const next = graphWithLink(useWorld.getState().bundle.graphs, left.id, right.id, {
        graphId: crypto.randomUUID(),
        leftNode: crypto.randomUUID(),
        rightNode: crypto.randomUUID(),
        edgeId: crypto.randomUUID(),
      });
      await useWorld.getState().saveGraph(next);
      await commit(get().proposals, {
        links: get().links.filter((item) => item.left !== link.left || item.right !== link.right),
      });
    },

    async rejectLink(link) {
      await commit(get().proposals, {
        links: get().links.filter((item) => item.left !== link.left || item.right !== link.right),
      });
    },

    clear() {
      if (get().phase === "running") return;
      void commit([], { links: [], problems: [], message: "", phase: "idle", mode: null });
    },

    reset(path) {
      epoch += 1;
      get().controller?.abort();
      set({
        forPath: path,
        phase: "idle",
        mode: null,
        proposals: [],
        links: [],
        dismissed: [],
        problems: [],
        message: "",
        progress: { done: 0, total: 0, label: "" },
        plan: null,
        controller: null,
      });
    },

    async load(path) {
      const seen = epoch;
      const api = await projectApi();
      const [file, continuity] = await Promise.all([
        api.loadReview(path, "canon"),
        api.loadContinuity(path),
      ]);
      if (seen !== epoch) return;
      if (useProject.getState().opened?.path !== path) return;
      set({
        forPath: path,
        proposals: normalizeCanonProposals(file.proposals),
        links: normalizeLinks(file.links),
        dismissed: continuity.dismissed,
      });
    },
  };
});
