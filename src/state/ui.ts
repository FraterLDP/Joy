import { create } from "zustand";

export type ThemeChoice = "system" | "light" | "dark";
export type Section = "composition" | "plot" | "world" | "brainstorm" | "settings";

interface UiState {
  theme: ThemeChoice;
  railHidden: boolean;
  section: Section;
  hydrate: () => void;
  setTheme: (theme: ThemeChoice) => void;
  toggleRail: () => void;
  setSection: (section: Section) => void;
}

const KEY = "joy-ui";

function persist(theme: ThemeChoice, railHidden: boolean) {
  localStorage.setItem(KEY, JSON.stringify({ theme, railHidden }));
}

export const useUi = create<UiState>((set, get) => ({
  theme: "system",
  railHidden: false,
  section: "composition",
  hydrate() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { theme?: ThemeChoice; railHidden?: boolean };
      if (parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system") {
        set({ theme: parsed.theme });
      }
      if (typeof parsed.railHidden === "boolean") set({ railHidden: parsed.railHidden });
    } catch {
      /* The desk still opens if the saved preference is unreadable. */
    }
  },
  setTheme(theme) {
    set({ theme });
    persist(theme, get().railHidden);
  },
  toggleRail() {
    const railHidden = !get().railHidden;
    set({ railHidden });
    persist(get().theme, railHidden);
  },
  setSection(section) {
    set({ section });
  },
}));

export function applyTheme(theme: ThemeChoice) {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
