import { create } from "zustand";
import type { LibraryDoc, LibraryDocInput, LibraryDocUpdate } from "@/data/library";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

interface LibraryState {
  path: string | null;
  docs: LibraryDoc[];
  selectedId: string | null;
  busy: boolean;
  error: string | null;
  load: (path: string) => Promise<void>;
  select: (id: string | null) => void;
  create: (input: LibraryDocInput) => Promise<LibraryDoc | null>;
  update: (id: string, update: LibraryDocUpdate) => Promise<LibraryDoc | null>;
  remove: (id: string) => Promise<void>;
  clearError: () => void;
  /** Drops the open library from memory. The files stay in the project folder. */
  clear: () => void;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  path: null,
  docs: [],
  selectedId: null,
  busy: false,
  error: null,
  async load(path) {
    set({ busy: true, error: null });
    try {
      const docs = await (await projectApi()).listLibrary(path);
      const current = get().path === path ? get().selectedId : null;
      const selectedId =
        current && docs.some((doc) => doc.id === current) ? current : (docs[0]?.id ?? null);
      set({ path, docs, selectedId, busy: false, error: null });
    } catch (error) {
      set({ busy: false, error: errorMessage(error) });
    }
  },
  select(id) {
    set({ selectedId: id, error: null });
  },
  async create(input) {
    const path = get().path;
    if (!path) return null;
    try {
      const created = await (await projectApi()).createLibraryDoc(path, input);
      const docs = [created, ...get().docs.filter((doc) => doc.id !== created.id)];
      set({ docs, selectedId: created.id, error: null });
      return created;
    } catch (error) {
      set({ error: errorMessage(error) });
      return null;
    }
  },
  async update(id, update) {
    const path = get().path;
    if (!path) return null;
    try {
      const updated = await (await projectApi()).updateLibraryDoc(path, id, update);
      const docs = get().docs.map((doc) => (doc.id === id ? updated : doc));
      set({ docs, error: null });
      const hits = useProject.getState().hits;
      if (hits.some((hit) => hit.id === id)) {
        useProject.setState({
          hits: hits.map((hit) => (hit.id === id ? { ...hit, title: updated.title } : hit)),
        });
      }
      return updated;
    } catch (error) {
      set({ error: errorMessage(error) });
      return null;
    }
  },
  async remove(id) {
    const path = get().path;
    if (!path) return;
    try {
      await (await projectApi()).deleteLibraryDoc(path, id);
      const trash = await (await projectApi()).listTrash(path).catch(() => null);
      if (trash) useProject.setState({ trash });
      const docs = get().docs.filter((doc) => doc.id !== id);
      const selectedId = get().selectedId === id ? (docs[0]?.id ?? null) : get().selectedId;
      set({ docs, selectedId, error: null });
      const hits = useProject.getState().hits;
      if (hits.some((hit) => hit.id === id)) {
        useProject.setState({ hits: hits.filter((hit) => hit.id !== id) });
      }
    } catch (error) {
      set({ error: errorMessage(error) });
    }
  },
  clearError() {
    set({ error: null });
  },
  clear() {
    set({ path: null, docs: [], selectedId: null, busy: false, error: null });
  },
}));
