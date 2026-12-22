import { create } from "zustand";

/** The book the Publish desk is working on. Null means the one being written. */
export const usePublish = create<{ bookId: string | null }>(() => ({ bookId: null }));
