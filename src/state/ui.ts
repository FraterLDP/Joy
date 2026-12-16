import { create } from "zustand";
import type { FocusEnd, FocusMode, FocusSession } from "@/data/focus";

export type ThemeChoice = "system" | "light" | "dark";
export type Section =
  "composition" | "slate" | "plot" | "world" | "library" | "brainstorm" | "settings";

/** The focus choices made before pressing Begin. Kept for the session, not saved. */
export interface FocusDraft {
  mode: FocusMode;
  end: FocusEnd;
  target: number;
  ambience: boolean;
}

interface UiState {
  theme: ThemeChoice;
  railHidden: boolean;
  typewriter: boolean;
  section: Section;
  focus: FocusSession | null;
  opening: boolean;
  report: { words: number; names: string[] } | null;
  capture: string | null;
  focusDraft: FocusDraft;
  hydrate: () => void;
  setTheme: (theme: ThemeChoice) => void;
  setTypewriter: (typewriter: boolean) => void;
  toggleRail: () => void;
  setSection: (section: Section) => void;
  startFocus: (session: FocusSession) => void;
  endFocus: (report: { words: number; names: string[] }) => void;
  dismissReport: () => void;
  showOpening: () => void;
  dismissOpening: () => void;
  requestCapture: (text: string) => void;
  takeCapture: () => string | null;
  setFocusDraft: (draft: Partial<FocusDraft>) => void;
}

const KEY = "joy-ui";

function persist(theme: ThemeChoice, railHidden: boolean, typewriter: boolean) {
  localStorage.setItem(KEY, JSON.stringify({ theme, railHidden, typewriter }));
}

export const useUi = create<UiState>((set, get) => ({
  theme: "system",
  railHidden: false,
  typewriter: false,
  section: "composition",
  focus: null,
  opening: false,
  report: null,
  capture: null,
  focusDraft: { mode: "drafting", end: "manual", target: 500, ambience: false },
  hydrate() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        theme?: ThemeChoice;
        railHidden?: boolean;
        typewriter?: boolean;
      };
      if (parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system") {
        set({ theme: parsed.theme });
      }
      if (typeof parsed.railHidden === "boolean") set({ railHidden: parsed.railHidden });
      if (typeof parsed.typewriter === "boolean") set({ typewriter: parsed.typewriter });
    } catch {
      /* The desk still opens if the saved preference is unreadable. */
    }
  },
  setTheme(theme) {
    set({ theme });
    persist(theme, get().railHidden, get().typewriter);
  },
  setTypewriter(typewriter) {
    set({ typewriter });
    persist(get().theme, get().railHidden, typewriter);
  },
  toggleRail() {
    const railHidden = !get().railHidden;
    set({ railHidden });
    persist(get().theme, railHidden, get().typewriter);
  },
  setSection(section) {
    const focus = get().focus;
    if (focus?.mode === "worldbuilding" && section !== "world") return;
    if (focus && focus.mode !== "worldbuilding" && section !== "composition") return;
    set({ section });
  },
  startFocus(session) {
    const section = session.mode === "worldbuilding" ? "world" : "composition";
    set({ focus: session, section, report: null });
  },
  endFocus(report) {
    set({ focus: null, report });
  },
  dismissReport() {
    set({ report: null });
  },
  showOpening() {
    set({ opening: true });
  },
  dismissOpening() {
    set({ opening: false });
  },
  requestCapture(text) {
    set({ capture: text });
  },
  takeCapture() {
    const text = get().capture;
    set({ capture: null });
    return text;
  },
  setFocusDraft(draft) {
    set({ focusDraft: { ...get().focusDraft, ...draft } });
  },
}));

export function applyTheme(theme: ThemeChoice) {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
