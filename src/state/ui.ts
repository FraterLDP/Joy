import { create } from "zustand";
import type { NewName } from "@/data/extract";
import type { FocusEnd, FocusMode, FocusSession } from "@/data/focus";
import { writingFontId, writingFontSize } from "@/data/writingFont";

export type ThemeChoice = "system" | "light" | "dark";
export type Section =
  | "composition"
  | "slate"
  | "plot"
  | "world"
  | "library"
  | "design"
  | "publish"
  | "brainstorm"
  | "settings";

/** One group of settings, shown at a time. */
export type SettingsPage = "writing" | "project" | "desks" | "files" | "ai" | "help";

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
  /** Curly quotes and long dashes while typing. */
  smartQuotes: boolean;
  /** Empty keeps Newsreader on the manuscript. */
  writingFont: string;
  /** 0 keeps the manuscript's current size. */
  writingSize: number;
  section: Section;
  settingsPage: SettingsPage;
  focus: FocusSession | null;
  opening: boolean;
  report: { words: number; names: NewName[] } | null;
  capture: string | null;
  /** Words to show and select when this scene opens. */
  seek: { sceneId: string; text: string } | null;
  focusDraft: FocusDraft;
  hydrate: () => void;
  setTheme: (theme: ThemeChoice) => void;
  setTypewriter: (typewriter: boolean) => void;
  setSmartQuotes: (smartQuotes: boolean) => void;
  setWritingFont: (writingFont: string) => void;
  setWritingSize: (writingSize: number) => void;
  toggleRail: () => void;
  setSection: (section: Section) => void;
  setSettingsPage: (settingsPage: SettingsPage) => void;
  startFocus: (session: FocusSession) => void;
  endFocus: (report: { words: number; names: NewName[] }) => void;
  dismissReport: () => void;
  showOpening: () => void;
  dismissOpening: () => void;
  seekText: (seek: { sceneId: string; text: string } | null) => void;
  requestCapture: (text: string) => void;
  takeCapture: () => string | null;
  setFocusDraft: (draft: Partial<FocusDraft>) => void;
}

const KEY = "joy-ui";

function persist(state: {
  theme: ThemeChoice;
  railHidden: boolean;
  typewriter: boolean;
  smartQuotes: boolean;
  writingFont: string;
  writingSize: number;
}) {
  const saved: {
    theme: ThemeChoice;
    railHidden: boolean;
    typewriter: boolean;
    writingFont?: string;
    writingSize?: number;
    smartQuotes?: boolean;
  } = {
    theme: state.theme,
    railHidden: state.railHidden,
    typewriter: state.typewriter,
    ...(state.smartQuotes ? {} : { smartQuotes: false }),
  };
  if (state.writingFont) saved.writingFont = state.writingFont;
  if (state.writingSize) saved.writingSize = state.writingSize;
  localStorage.setItem(KEY, JSON.stringify(saved));
}

export const useUi = create<UiState>((set, get) => ({
  theme: "system",
  railHidden: false,
  typewriter: false,
  smartQuotes: true,
  writingFont: "",
  writingSize: 0,
  section: "composition",
  settingsPage: "writing",
  focus: null,
  opening: false,
  report: null,
  capture: null,
  seek: null,
  focusDraft: { mode: "drafting", end: "manual", target: 500, ambience: false },
  hydrate() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        theme?: ThemeChoice;
        railHidden?: boolean;
        typewriter?: boolean;
        smartQuotes?: boolean;
        writingFont?: string;
        writingSize?: number;
      };
      if (parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system") {
        set({ theme: parsed.theme });
      }
      if (typeof parsed.railHidden === "boolean") set({ railHidden: parsed.railHidden });
      if (parsed.smartQuotes === false) set({ smartQuotes: false });
      if (typeof parsed.typewriter === "boolean") set({ typewriter: parsed.typewriter });
      set({
        writingFont: writingFontId(parsed.writingFont),
        writingSize: writingFontSize(parsed.writingSize),
      });
    } catch {
      /* The desk still opens if the saved preference is unreadable. */
    }
  },
  setTheme(theme) {
    set({ theme });
    persist(get());
  },
  setSmartQuotes(smartQuotes) {
    set({ smartQuotes });
    persist(get());
  },
  setTypewriter(typewriter) {
    set({ typewriter });
    persist(get());
  },
  setWritingFont(writingFont) {
    const next = writingFontId(writingFont);
    set({ writingFont: next });
    persist(get());
  },
  setWritingSize(writingSize) {
    const next = writingFontSize(writingSize);
    set({ writingSize: next });
    persist(get());
  },
  toggleRail() {
    const railHidden = !get().railHidden;
    set({ railHidden });
    persist(get());
  },
  setSettingsPage(settingsPage) {
    set({ settingsPage });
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
  seekText(seek) {
    set({ seek });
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
