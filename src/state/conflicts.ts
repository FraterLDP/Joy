import { create } from "zustand";
export const useConflicts = create<{ path: string; items: string[] }>(() => ({
  path: "",
  items: [],
}));
