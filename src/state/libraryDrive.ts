import { create } from "zustand";
import { libraryFileToText, libraryTitleFromFileName, type LibraryDoc } from "@/data/library";
import { decodeBase64 } from "@/lib/base64";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useDrive } from "@/state/drive";
import { flushPending } from "@/state/editorBridge";
import { useLibrary } from "@/state/library";

/** How long a look at Drive stays good while the writer moves between windows. */
const FRESH = 5 * 60_000;

interface LibraryDriveState {
  busy: "" | "choosing" | "adding" | "checking";
  notice: string;
  error: string;
  /** Documents that changed both here and in Drive, and when they last changed there. */
  changed: Record<string, string>;
  /** Documents whose file is not in Drive any more, or not shared any more. */
  gone: string[];
  /** Opens Google's page for choosing files and adds what is chosen. */
  add: () => Promise<void>;
  /** Stops waiting for the browser. */
  stopWaiting: () => void;
  /** Brings in what changed in Drive. A document that was changed here too is left for the writer. */
  check: (quiet?: boolean) => Promise<void>;
  takeDrive: (doc: LibraryDoc) => Promise<void>;
  keepMine: (doc: LibraryDoc) => Promise<void>;
  clear: () => void;
}

function count(number: number, one: string, many: string): string {
  return number === 1 ? `1 ${one}` : `${number} ${many}`;
}

async function readPaper(id: string) {
  const paper = await (await projectApi()).driveRead(id);
  if (!paper) return null;
  const bytes = decodeBase64(paper.base64);
  const body = await libraryFileToText(paper.fileName, bytes.slice().buffer);
  return { fileName: paper.fileName, link: { id, changed: paper.changed }, body };
}

export const useLibraryDrive = create<LibraryDriveState>((set, get) => {
  /** Goes up when the writer stops waiting or leaves the project, so a late answer adds nothing. */
  let turn = 0;
  let looked = 0;

  const linked = () => useLibrary.getState().docs.filter((doc) => doc.drive);
  const without = (id: string) =>
    Object.fromEntries(Object.entries(get().changed).filter(([key]) => key !== id));

  /** Reads the open library's own copy again, because a page may have been saved meanwhile. */
  async function current(id: string): Promise<LibraryDoc | undefined> {
    await flushPending();
    return useLibrary.getState().docs.find((doc) => doc.id === id);
  }

  async function addFiles(ids: string[], mine: number) {
    let added = 0;
    let known = 0;
    const failures: string[] = [];
    for (const id of ids) {
      if (linked().some((doc) => doc.drive?.id === id)) {
        known += 1;
        continue;
      }
      try {
        const paper = await readPaper(id);
        if (mine !== turn) return;
        if (!paper) throw new Error("Google Drive did not give Joy one of those files.");
        const made = await useLibrary.getState().create({
          title: libraryTitleFromFileName(paper.fileName),
          sourceFileName: paper.fileName,
          body: paper.body,
          useInChat: true,
          drive: paper.link,
        });
        if (!made) return;
        added += 1;
      } catch (error) {
        if (mine !== turn) return;
        failures.push(errorMessage(error));
      }
    }
    const parts = [
      added ? `Added ${count(added, "document", "documents")} from Google Drive.` : "",
      known ? `${count(known, "file was", "files were")} in the Library already.` : "",
    ];
    set({
      notice: parts.filter(Boolean).join(" "),
      error: [...new Set(failures)].join(" "),
    });
  }

  return {
    busy: "",
    notice: "",
    error: "",
    changed: {},
    gone: [],
    async add() {
      if (get().busy) return;
      const mine = ++turn;
      set({ busy: "choosing", notice: "", error: "" });
      try {
        const picked = await (await projectApi()).drivePick();
        if (picked) {
          useDrive.setState((state) => ({
            account: picked.account,
            status: { ...state.status, connected: true },
          }));
        }
        if (mine !== turn) return;
        if (!picked || picked.files.length === 0) {
          set({ notice: "No files were chosen." });
          return;
        }
        set({ busy: "adding" });
        await addFiles(picked.files, mine);
      } catch (error) {
        if (mine === turn) set({ error: errorMessage(error) });
      } finally {
        if (mine === turn) set({ busy: "" });
      }
    },
    stopWaiting() {
      turn += 1;
      set({ busy: "", notice: "", error: "" });
    },
    async check(quiet = false) {
      if (get().busy || linked().length === 0) return;
      if (quiet && Date.now() - looked < FRESH) return;
      const mine = ++turn;
      const path = useLibrary.getState().path;
      set({ busy: "checking", ...(quiet ? {} : { notice: "", error: "" }) });
      try {
        const api = await projectApi();
        if (!(await api.driveStatus(null)).connected) {
          if (!quiet) set({ error: "Connect Google Drive in Settings first." });
          return;
        }
        const now = await api.driveChanges(linked().map((doc) => doc.drive!.id));
        const changed: Record<string, string> = {};
        const gone: string[] = [];
        const failures: string[] = [];
        let brought = 0;
        for (const { id, drive } of linked()) {
          if (mine !== turn || useLibrary.getState().path !== path) return;
          const latest = now[drive!.id];
          if (!latest) {
            gone.push(id);
            continue;
          }
          if (latest === drive!.changed) continue;
          try {
            const paper = await readPaper(drive!.id);
            const doc = await current(id);
            if (mine !== turn || useLibrary.getState().path !== path) return;
            if (!doc?.drive || !paper) continue;
            if (doc.edited) {
              changed[id] = paper.link.changed;
              continue;
            }
            if (await useLibrary.getState().update(id, { body: paper.body, drive: paper.link }))
              brought += 1;
          } catch (error) {
            failures.push(errorMessage(error));
          }
        }
        looked = Date.now();
        const waiting = Object.keys(changed).length;
        set({
          changed,
          gone,
          error: [...new Set(failures)].join(" "),
          notice: brought
            ? `Brought in ${count(brought, "change", "changes")} from Google Drive.`
            : quiet || waiting
              ? get().notice
              : "Everything from Google Drive is up to date.",
        });
      } catch (error) {
        // Nobody asked for a quiet look, and working offline is not a fault.
        if (mine === turn && !quiet) set({ error: errorMessage(error) });
      } finally {
        if (mine === turn) set({ busy: "" });
      }
    },
    async takeDrive({ id }) {
      if (get().busy) return;
      set({ busy: "adding", notice: "", error: "" });
      try {
        const before = await current(id);
        if (!before?.drive) return;
        const paper = await readPaper(before.drive.id);
        if (!paper) throw new Error("That file is not in Google Drive any more.");
        const library = useLibrary.getState();
        const doc = await current(id);
        if (!doc) return;
        // The writer's own words are kept as a note before Drive's take their place.
        const mine = doc.edited
          ? await library.create({
              title: `${doc.title} (my changes)`,
              tags: doc.tags,
              body: doc.body,
              useInChat: false,
            })
          : doc;
        if (!mine) return;
        library.select(id);
        if (!(await library.update(id, { body: paper.body, drive: paper.link }))) return;
        set({
          changed: without(id),
          notice: doc.edited ? `Your version is kept as “${doc.title} (my changes)”.` : "",
        });
      } catch (error) {
        set({ error: errorMessage(error) });
      } finally {
        set({ busy: "" });
      }
    },
    async keepMine({ id }) {
      const doc = await current(id);
      const latest = get().changed[id];
      if (!doc?.drive || !latest) return;
      const link = { id: doc.drive.id, changed: latest };
      if (await useLibrary.getState().update(id, { drive: link })) set({ changed: without(id) });
    },
    clear() {
      turn += 1;
      looked = 0;
      set({ busy: "", notice: "", error: "", changed: {}, gone: [] });
    },
  };
});

/** Looks for changes when a project opens and when the writer comes back to Joy. */
export function watchLibraryDrive(): () => void {
  const { check, clear } = useLibraryDrive.getState();
  clear();
  void check(true);
  const onShow = () => {
    if (document.visibilityState === "visible") void check(true);
  };
  document.addEventListener("visibilitychange", onShow);
  return () => {
    document.removeEventListener("visibilitychange", onShow);
    clear();
  };
}
