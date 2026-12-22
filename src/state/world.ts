import { create } from "zustand";
import { starterMonths } from "@/data/calendar";
import { mergedEntryScope, planEntryMerge } from "@/data/mergeCanon";
import { useProject } from "./project";
import type {
  CanonEntry,
  CustomTemplate,
  ProseDoc,
  StoryCalendar,
  StoryGraph,
  StoryMap,
  Timeline,
  WorldBundle,
} from "@/data/worldTypes";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";

export type WorldTab = "wiki" | "fill" | "continuity" | "maps" | "timelines" | "bonds" | "preview";

interface WorldState {
  path: string | null;
  bundle: WorldBundle;
  prose: ProseDoc[];
  tab: WorldTab;
  entryId: string | null;
  mapId: string | null;
  timelineId: string | null;
  graphId: string | null;
  focusPinId: string | null;
  error: string | null;
  load: (path: string) => Promise<void>;
  setTab: (tab: WorldTab) => void;
  openEntry: (id: string) => void;
  saveEntry: (entry: CanonEntry) => Promise<void>;
  mergeEntries: (keepId: string, selectedIds: string[]) => Promise<void>;
  removeEntry: (id: string) => Promise<void>;
  saveTemplates: (templates: CustomTemplate[]) => Promise<void>;
  saveMap: (map: StoryMap) => Promise<void>;
  removeMap: (id: string) => Promise<void>;
  saveCalendar: (calendar: StoryCalendar) => Promise<void>;
  saveTimeline: (timeline: Timeline) => Promise<void>;
  removeTimeline: (id: string) => Promise<void>;
  saveGraph: (graph: StoryGraph) => Promise<void>;
  removeGraph: (id: string) => Promise<void>;
  setFocusPin: (id: string | null) => void;
  /** Drops the open world's memory. Files in the project folder stay where they are. */
  clear: () => void;
}

const empty = (): WorldBundle => ({
  entries: [],
  templates: [],
  maps: [],
  calendars: [{ id: "starter-year", name: "Starter year", months: starterMonths() }],
  timelines: [],
  graphs: [],
});

async function refresh(
  path: string,
  set: (partial: Partial<WorldState>) => void,
  bundle?: WorldBundle,
) {
  const api = await projectApi();
  const next = bundle ?? (await api.loadWorld(path));
  const prose = await api.listProse(path);
  set({ path, bundle: next, prose, error: null });
}

async function noteTrash(path: string) {
  const trash = await (await projectApi()).listTrash(path).catch(() => null);
  if (trash) useProject.setState({ trash });
}

export const useWorld = create<WorldState>((set, get) => ({
  path: null,
  bundle: empty(),
  prose: [],
  tab: "wiki",
  entryId: null,
  mapId: null,
  timelineId: null,
  graphId: null,
  focusPinId: null,
  error: null,
  async load(path) {
    try {
      const api = await projectApi();
      let bundle = await api.loadWorld(path);
      if (bundle.calendars.length === 0) {
        await api.writeCalendar(path, {
          id: "starter-year",
          name: "Starter year",
          months: starterMonths(),
        });
        bundle = await api.loadWorld(path);
      }
      const prose = await api.listProse(path);
      set({ path, bundle, prose, error: null });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  setTab(tab) {
    set({ tab });
  },
  openEntry(id) {
    set({ tab: "wiki", entryId: id });
  },
  async saveEntry(entry) {
    const path = get().path;
    if (!path) return;
    try {
      await (await projectApi()).writeEntry(path, entry);
      await refresh(path, set);
      set({ entryId: entry.id });
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  async mergeEntries(keepId, selectedIds) {
    const { path } = get();
    const opened = useProject.getState().opened;
    if (!path || opened?.path !== path) throw new Error("Open the project before merging entries.");
    const api = await projectApi();
    try {
      const plan = planEntryMerge(await api.loadWorld(path), keepId, selectedIds);
      const ai = useProject.getState().opened?.manifest.ai;
      if (useProject.getState().opened?.path !== path) {
        throw new Error("The open project changed. Start the merge again.");
      }
      if (ai && ai.context.entryIds !== null) {
        const entryIds = mergedEntryScope(ai.context.entryIds, keepId, plan.removed);
        const manifest = await api.updateProject(path, {
          ai: { ...ai, context: { ...ai.context, entryIds } },
        });
        useProject.setState((state) =>
          state.opened?.path === path ? { opened: { ...state.opened, manifest } } : {},
        );
      }
      const updated = new Date().toISOString();
      await api.writeEntry(path, { ...plan.merged, updated });
      for (const entry of plan.linkedEntries) await api.writeEntry(path, { ...entry, updated });
      for (const map of plan.maps) await api.writeMap(path, map);
      for (const timeline of plan.timelines) await api.writeTimeline(path, timeline);
      for (const graph of plan.graphs) await api.writeGraph(path, graph);
      // Delete sources only after their content and references have been saved.
      for (const id of plan.removed) await api.deleteEntry(path, id);
    } finally {
      if (get().path === path) {
        await refresh(path, (partial) => {
          if (get().path === path) set(partial);
        });
      }
    }
    if (get().path === path) set({ entryId: keepId });
  },
  async removeEntry(id) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).deleteEntry(path, id);
    await refresh(path, set);
    await noteTrash(path);
    if (get().entryId === id) set({ entryId: null });
  },
  async saveTemplates(templates) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).writeTemplates(path, templates);
    await refresh(path, set);
  },
  async saveMap(map) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).writeMap(path, map);
    await refresh(path, set);
    set({ mapId: map.id });
  },
  async removeMap(id) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).deleteMap(path, id);
    await refresh(path, set);
    await noteTrash(path);
    if (get().mapId === id) set({ mapId: null });
  },
  async saveCalendar(calendar) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).writeCalendar(path, calendar);
    await refresh(path, set);
  },
  async saveTimeline(timeline) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).writeTimeline(path, timeline);
    await refresh(path, set);
    set({ timelineId: timeline.id });
  },
  async removeTimeline(id) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).deleteTimeline(path, id);
    await refresh(path, set);
  },
  async saveGraph(graph) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).writeGraph(path, graph);
    await refresh(path, set);
    set({ graphId: graph.id });
  },
  async removeGraph(id) {
    const path = get().path;
    if (!path) return;
    await (await projectApi()).deleteGraph(path, id);
    await refresh(path, set);
  },
  setFocusPin(id) {
    set({ focusPinId: id });
  },
  clear() {
    set({
      path: null,
      bundle: empty(),
      prose: [],
      tab: "wiki",
      entryId: null,
      mapId: null,
      timelineId: null,
      graphId: null,
      focusPinId: null,
      error: null,
    });
  },
}));
