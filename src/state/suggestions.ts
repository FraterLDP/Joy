import { create } from "zustand";
import { PLOT_COLORS, type PlotCard } from "@/data/plot";
import {
  applySceneEdits,
  emptySuggestions,
  normalizeSuggestions,
  replaceSuggestion,
  reviewSuggestion,
  settleEdits,
  type Suggestion,
  type SuggestionFile,
} from "@/data/suggestions";
import { fieldsFor, templatesFor } from "@/data/templates";
import type { NodeMeta } from "@/data/types";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { holdEditor, releaseEditor } from "@/state/editorBridge";
import { measure } from "@/data/aiRecord";
import { record } from "@/state/aiRecord";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

export const REVISION_SNAPSHOT = "Before Claude's revision";
export const CHAT_REVISION_SNAPSHOT = "Before a suggested revision";

interface SuggestionState {
  path: string | null;
  file: SuggestionFile;
  note: string;
  busy: boolean;
  load: (path: string) => Promise<void>;
  /** Reads the file again; the connector adds to it while Joy is open. */
  refresh: () => Promise<void>;
  /** Adds one made in Joy. What is still open in the one it replaces is set aside. */
  add: (path: string, item: Suggestion, replaces?: string) => Promise<void>;
  accept: (item: Suggestion) => Promise<void>;
  reject: (item: Suggestion) => Promise<void>;
  /** Accepts or rejects some of a revision's edits. */
  reviewEdits: (
    item: Suggestion,
    indexes: number[],
    status: "accepted" | "rejected",
  ) => Promise<void>;
  setNote: (note: string) => void;
  /** Drops suggestions from memory. The file in the project folder stays. */
  clear: () => void;
}

export const useSuggestions = create<SuggestionState>((set, get) => {
  /** Reads, changes and writes the file in one go so a suggestion that just arrived is kept. */
  async function update(change: (file: SuggestionFile) => SuggestionFile) {
    const path = get().path;
    if (!path) return;
    const api = await projectApi();
    const fresh = normalizeSuggestions(await api.loadSuggestions(path));
    const next = change(fresh);
    await api.writeSuggestions(path, next);
    if (get().path === path) set({ file: next });
  }

  function projectNode(id: string): NodeMeta | undefined {
    return useProject.getState().opened?.nodes.find((node) => node.id === id);
  }

  async function worldReady(path: string) {
    const world = useWorld.getState();
    if (world.path !== path) await world.load(path);
    return useWorld.getState();
  }

  async function applyEdits(item: Suggestion, indexes: number[]) {
    const path = get().path;
    const sceneId = item.sceneId;
    const node = sceneId ? projectNode(sceneId) : undefined;
    if (!path || !sceneId || !node) throw new Error("That scene is no longer in the project.");
    await holdEditor(sceneId);
    let outcome;
    // The held editor is replaced by a fresh one once the scene changes. Until then it must
    // stay held, or its save on closing would write the old text back.
    let changed = false;
    try {
      const api = await projectApi();
      const current = await api.readScene(path, sceneId);
      outcome = applySceneEdits(current.body, item.edits ?? [], indexes);
      if (outcome.applied.length) {
        const words = countWords(outcome.body);
        const scene = await api.replaceSceneText(
          path,
          sceneId,
          outcome.body,
          words,
          current.notes,
          node,
          item.source ? CHAT_REVISION_SNAPSHOT : REVISION_SNAPSHOT,
        );
        useProject.getState().sceneChanged(scene, words);
        changed = true;
        void record(path, {
          kind: "accepted",
          what: "scene-edit",
          model: item.source || "Claude",
          place: node.title,
          changes: outcome.applied.length,
          ...measure(current.body, outcome.body),
        });
      }
    } finally {
      if (!changed) releaseEditor(sceneId);
    }
    const result = outcome;
    await update((file) => {
      const latest = file.items.find((entry) => entry.id === item.id) ?? item;
      return replaceSuggestion(
        file,
        settleEdits(
          latest,
          result.applied.map((index) => ({ index, status: "accepted" as const })),
        ),
      );
    });
    if (result.conflicts.length) {
      set({
        note:
          result.conflicts.length === 1
            ? "One change was left out: that passage changed since it was suggested."
            : `${result.conflicts.length} changes were left out: those passages changed since they were suggested.`,
      });
    } else {
      set({ note: `Revised ${node.title}. A snapshot of the earlier text is in Versions.` });
    }
  }

  async function addScene(item: Suggestion) {
    const path = get().path;
    const chapterId = item.chapterId;
    if (!path || !chapterId || !projectNode(chapterId)) {
      throw new Error("That chapter is no longer in the project.");
    }
    const api = await projectApi();
    const created = await api.createNode(path, chapterId, "scene", item.title || "New scene");
    let nodes = [...(useProject.getState().opened?.nodes ?? []), created];
    if (item.afterSceneId) {
      const siblings = nodes
        .filter((node) => node.parentId === chapterId && node.kind === "scene")
        .sort((a, b) => a.order - b.order)
        .map((node) => node.id)
        .filter((id) => id !== created.id);
      const at = siblings.indexOf(item.afterSceneId);
      if (at >= 0) {
        siblings.splice(at + 1, 0, created.id);
        nodes = await api.moveNode(path, created.id, chapterId, siblings);
      }
    }
    const placed = nodes.find((node) => node.id === created.id) ?? created;
    const words = countWords(item.body);
    await api.writeScene(path, created.id, item.body, words, null, [], placed);
    useProject
      .getState()
      .setNodes(
        nodes.map((node) => (node.id === created.id ? { ...node, wordCount: words } : node)),
      );
    set({ note: `Added ${placed.title} to ${item.chapterTitle || "the chapter"}.` });
  }

  async function addNote(item: Suggestion) {
    const path = get().path;
    const sceneId = item.sceneId ?? useProject.getState().scene?.id;
    const node = sceneId ? projectNode(sceneId) : undefined;
    if (!path || !sceneId || !node) throw new Error("Open a scene, then accept the margin note.");
    await holdEditor(sceneId);
    let changed = false;
    try {
      const api = await projectApi();
      const current = await api.readScene(path, sceneId);
      const notes = [
        ...current.notes,
        {
          id: crypto.randomUUID(),
          quote: item.title || "A suggestion",
          body: item.body,
          created: new Date().toISOString(),
        },
      ];
      const words = node.wordCount;
      await api.writeScene(path, sceneId, current.body, words, current.yjsBase64, notes, node);
      useProject.getState().sceneChanged({ ...current, notes }, words);
      changed = true;
    } finally {
      if (!changed) releaseEditor(sceneId);
    }
    set({ note: `Added the note to ${node.title}.` });
  }

  async function saveCanon(item: Suggestion) {
    const path = get().path;
    if (!path) return;
    const world = await worldReady(path);
    const now = new Date().toISOString();
    const existing = item.entryId
      ? world.bundle.entries.find((entry) => entry.id === item.entryId)
      : undefined;
    if (item.entryId && !existing) throw new Error("That canon entry is no longer there.");
    if (existing) {
      await world.saveEntry({ ...existing, body: item.body, updated: now });
      set({ note: `Updated ${existing.title}.` });
      return;
    }
    const known = templatesFor(world.bundle.templates).map((template) => template.slug);
    const entryType = item.entryType && known.includes(item.entryType) ? item.entryType : "lore";
    await world.saveEntry({
      id: crypto.randomUUID(),
      entryType,
      title: item.title || "Suggestion",
      aliases: [],
      tags: ["suggestion"],
      secret: false,
      spoilerLevel: 0,
      fields: fieldsFor(entryType, world.bundle.templates),
      progressions: [],
      links: [],
      body: item.body,
      created: now,
      updated: now,
    });
    set({ note: `Added ${item.title || "the entry"} to canon.` });
  }

  async function addPlotCard(item: Suggestion) {
    const path = get().path;
    if (!path) return;
    const api = await projectApi();
    const board = await api.loadBoard(path);
    let plotlines = board.plotlines;
    let plotline =
      plotlines.find(
        (line) => item.plotline && line.name.toLowerCase() === item.plotline.toLowerCase(),
      ) ?? plotlines[0];
    if (!plotline) {
      plotline = { id: crypto.randomUUID(), name: "Main", color: PLOT_COLORS[0] };
      plotlines = [plotline];
    }
    const card: PlotCard = {
      id: crypto.randomUUID(),
      plotlineId: plotline.id,
      chapterId: item.chapterId && projectNode(item.chapterId) ? item.chapterId : null,
      sceneId: null,
      title: item.title || "New card",
      pov: "",
      goal: item.body,
      conflict: item.conflict ?? "",
      status: "not-started",
      color: plotline.color,
      tags: ["suggestion"],
      custom: [],
      order: Math.max(-1, ...board.cards.map((entry) => entry.order)) + 1,
    };
    await api.writeBoard(path, { ...board, plotlines, cards: [...board.cards, card] });
    set({ note: `Added ${card.title} to the plot board.` });
  }

  async function addEvent(item: Suggestion) {
    const path = get().path;
    if (!path) return;
    const world = await worldReady(path);
    const timeline =
      world.bundle.timelines.find((entry) => entry.id === item.timelineId) ??
      world.bundle.timelines[0];
    if (!timeline) throw new Error("Make a timeline in World first, then accept the event.");
    await world.saveTimeline({
      ...timeline,
      events: [
        ...timeline.events,
        {
          id: crypto.randomUUID(),
          title: item.title || "Event",
          year: item.year ?? 0,
          month: item.month ?? 1,
          day: item.day ?? 1,
          entryIds: [],
          mapId: null,
          pinId: null,
          summary: item.body,
        },
      ],
    });
    set({ note: `Added ${item.title || "the event"} to ${timeline.title}.` });
  }

  return {
    path: null,
    file: emptySuggestions(),
    note: "",
    busy: false,
    async load(path) {
      if (get().path !== path) set({ path, file: emptySuggestions(), note: "" });
      await get().refresh();
    },
    async refresh() {
      const path = get().path;
      if (!path) return;
      try {
        const loaded = normalizeSuggestions(await (await projectApi()).loadSuggestions(path));
        if (get().path !== path) return;
        if (JSON.stringify(loaded) !== JSON.stringify(get().file)) set({ file: loaded });
      } catch {
        // A file being written right now reads again on the next refresh.
      }
    },
    async add(path, item, replaces) {
      if (get().path !== path) await get().load(path);
      await update((file) => {
        const old = file.items.find((entry) => entry.id === replaces && entry.status === "open");
        const open = (old?.edits ?? []).flatMap((edit, index) =>
          (edit.status ?? "open") === "open" ? [{ index, status: "rejected" as const }] : [],
        );
        const kept = old ? replaceSuggestion(file, settleEdits(old, open)) : file;
        return { items: [...kept.items, item] };
      });
      set({ note: "" });
    },
    async accept(item) {
      if (get().busy) return;
      set({ busy: true, note: "" });
      try {
        if (item.kind === "scene-edit") {
          const open = (item.edits ?? []).flatMap((edit, index) =>
            (edit.status ?? "open") === "open" ? [index] : [],
          );
          await applyEdits(item, open);
        } else {
          if (item.kind === "scene-new") await addScene(item);
          if (item.kind === "note") await addNote(item);
          if (item.kind === "canon") await saveCanon(item);
          if (item.kind === "plot-card") await addPlotCard(item);
          if (item.kind === "timeline-event") await addEvent(item);
          const path = get().path;
          if (path)
            void record(path, {
              kind: "accepted",
              what: item.kind,
              model: item.source || "Claude",
              changes: 1,
              ...(item.kind === "scene-new"
                ? { place: item.title || "New scene", ...measure("", item.body) }
                : { added: 0, removed: 0, sentences: 0 }),
            });
          await update((file) => reviewSuggestion(file, item.id, "accepted"));
        }
      } catch (error) {
        set({ note: errorMessage(error) });
      } finally {
        set({ busy: false });
      }
    },
    async reject(item) {
      if (get().busy) return;
      set({ busy: true, note: "" });
      try {
        await update((file) => {
          const latest = file.items.find((entry) => entry.id === item.id) ?? item;
          if (latest.kind !== "scene-edit") return reviewSuggestion(file, item.id, "rejected");
          const open = (latest.edits ?? []).flatMap((edit, index) =>
            (edit.status ?? "open") === "open" ? [{ index, status: "rejected" as const }] : [],
          );
          return replaceSuggestion(file, settleEdits(latest, open));
        });
        set({ note: "Set aside. Nothing changed." });
      } catch (error) {
        set({ note: errorMessage(error) });
      } finally {
        set({ busy: false });
      }
    },
    async reviewEdits(item, indexes, status) {
      if (get().busy || !indexes.length) return;
      set({ busy: true, note: "" });
      try {
        if (status === "accepted") await applyEdits(item, indexes);
        else {
          await update((file) => {
            const latest = file.items.find((entry) => entry.id === item.id) ?? item;
            return replaceSuggestion(
              file,
              settleEdits(
                latest,
                indexes.map((index) => ({ index, status })),
              ),
            );
          });
          set({ note: "Set that change aside." });
        }
      } catch (error) {
        set({ note: errorMessage(error) });
      } finally {
        set({ busy: false });
      }
    },
    setNote(note) {
      set({ note });
    },
    clear() {
      set({ path: null, file: emptySuggestions(), note: "", busy: false });
    },
  };
});
