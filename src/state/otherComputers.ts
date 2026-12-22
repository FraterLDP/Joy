import { sameText } from "@/data/sidecar";
import { countWords } from "@/data/words";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

/** One per window, so two windows on one computer are told about each other as well. */
const session = crypto.randomUUID();
const BEAT = 2 * 60_000;

/**
 * For a project kept in Dropbox, OneDrive, or iCloud. Warns when it is open somewhere else, and
 * reads the book again when the writer comes back to this window. Returns a stop function.
 */
export function watchOtherComputers(path: string): () => void {
  let live = true;
  let looking = false;
  const told = new Set<string>();

  async function beat() {
    // A read-only or missing folder is reported when Joy next saves, not here.
    const others = await (await projectApi()).markProjectOpen(path, session).catch(() => []);
    const opened = useProject.getState().opened;
    if (!live || opened?.path !== path) return;
    const fresh = others.filter((name) => !told.has(name));
    if (fresh.length === 0) return;
    fresh.forEach((name) => told.add(name));
    useProject.setState({
      opened: {
        ...opened,
        notices: [
          ...(opened.notices ?? []),
          `This project is open on ${fresh.join(" and ")} too. Close it there before you write here. If you write in both, Joy keeps both texts, in Versions.`,
        ],
      },
    });
  }

  async function back() {
    if (looking) return;
    looking = true;
    try {
      await catchUp(path);
      await beat();
    } catch {
      // The folder may be syncing or away. The page on screen is still whole.
    } finally {
      looking = false;
    }
  }
  const onFocus = () => void back();

  void beat();
  const timer = window.setInterval(() => void beat(), BEAT);
  // A phone app comes back without a focus event.
  const onShow = () => {
    if (document.visibilityState === "visible") onFocus();
  };
  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onShow);
  return () => {
    live = false;
    window.clearInterval(timer);
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onShow);
    void projectApi()
      .then((api) => api.markProjectClosed(path, session))
      .catch(() => undefined);
  };
}

/** Called before the window closes, so the next computer is not warned about this one. */
export async function leaveProject(path: string): Promise<void> {
  await (await projectApi()).markProjectClosed(path, session).catch(() => undefined);
}

/**
 * Shows what another program or computer has written, unless something here is not saved yet.
 * Says whether the screen now holds what the folder does.
 */
export async function catchUp(path: string): Promise<boolean> {
  const quiet = () => {
    const state = useProject.getState();
    return (
      state.opened?.path === path &&
      state.saveState === "saved" &&
      !state.busy &&
      state.editingChapterId === null &&
      useUi.getState().section !== "world"
    );
  };
  if (!quiet()) return false;
  const api = await projectApi();
  const open = useProject.getState().scene;
  const fresh = open ? await api.readScene(path, open.id).catch(() => null) : null;
  const disk = await api.openProject(path);
  const history = await api.loadHistory(path);
  const state = useProject.getState();
  const opened = state.opened;
  if (!quiet() || !opened || state.scene?.id !== open?.id) return false;
  if (JSON.stringify(disk.nodes) !== JSON.stringify(opened.nodes)) {
    useProject.setState({
      opened: {
        ...opened,
        nodes: disk.nodes,
        notices: [...new Set([...(opened.notices ?? []), ...(disk.notices ?? [])])],
      },
    });
    void useWorld.getState().load(path);
  }
  useProject.setState({ history });
  if (open && !disk.nodes.some((node) => node.id === open.id)) {
    useProject.setState({ scene: null });
  } else if (open && fresh && !sameText(fresh.body, state.scene?.body ?? "")) {
    const words = countWords(fresh.body);
    const before = state.baselines[open.id];
    // Words written on the other computer are not this sitting's words.
    if (before !== undefined) {
      useProject.setState({
        baselines: { ...state.baselines, [open.id]: before + words - state.liveWords },
      });
    }
    useProject.getState().sceneChanged(fresh, words);
  }
  return true;
}
