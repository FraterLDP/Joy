import { create } from "zustand";

export const usePreflightBook = create<{
  bookId: string | null;
  open: (bookId: string) => void;
  close: () => void;
}>((set) => ({
  bookId: null,
  open: (bookId) => set({ bookId }),
  close: () => set({ bookId: null }),
}));
