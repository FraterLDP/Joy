import { create } from "zustand";
import type { DriveProject, DriveStatus } from "@/data/drive";
import { errorMessage } from "@/lib/message";
import { projectApi, type ProjectApi } from "@/persistence/api";
import { flushEditor } from "@/state/editorBridge";
import { catchUp } from "@/state/otherComputers";
import { settleSaves, useProject } from "@/state/project";

/** Long enough that a writer in full flow is not sending every sentence. */
const AFTER_SAVE = 15_000;
/** How often to look for writing from another device while Joy is open. */
const LOOK = 5 * 60_000;
/** A window that is closing waits this long for the last words to be sent. */
const ON_CLOSE = 8_000;

const OFF: DriveStatus = {
  available: false,
  connected: false,
  on: false,
  synced: "",
  encrypted: false,
  locked: false,
  moving: false,
};

interface DriveState {
  status: DriveStatus;
  account: string;
  busy: "" | "connecting" | "syncing" | "opening";
  error: string;
  /** The copy in Drive is encrypted, and this device has to be given the passphrase. */
  asking: boolean;
  /** A new recovery code. It is on screen until the writer says they have it. */
  code: string;
  load: (path?: string) => Promise<void>;
  connect: () => Promise<boolean>;
  disconnect: () => Promise<void>;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
  unlock: (secret: string) => Promise<boolean>;
  encrypt: (passphrase: string) => Promise<boolean>;
  decrypt: () => Promise<boolean>;
  changePassphrase: (passphrase: string) => Promise<boolean>;
  codeKept: () => void;
  sync: () => Promise<void>;
  projects: () => Promise<DriveProject[]>;
  open: (project: DriveProject, parentDir: string, secret?: string) => Promise<void>;
}

/** Set by a save, and cleared when a sync has sent it. */
let unsent = false;
/** Set when a sync changed the folder while the page could not be read again. */
let stale = false;
let running: Promise<void> | null = null;

export const useDrive = create<DriveState>((set, get) => {
  async function attempt(busy: DriveState["busy"], work: () => Promise<void>): Promise<boolean> {
    set({ busy, error: "" });
    try {
      await work();
      return true;
    } catch (error) {
      set({ error: errorMessage(error) });
      return false;
    } finally {
      set({ busy: "" });
    }
  }
  const project = () => useProject.getState().opened?.path;

  /** Changes how the project is kept, then syncs it that way without holding up the screen. */
  async function change(work: (api: ProjectApi, path: string) => Promise<void>): Promise<boolean> {
    const path = project();
    if (!path) return false;
    // One that began before the change would otherwise stand in for the one after it.
    await running;
    const done = await attempt("syncing", async () => work(await projectApi(), path));
    await reload(path);
    if (done) void get().sync();
    return done;
  }
  /** Reads the status again, and leaves a message about what went wrong where it is. */
  async function reload(path: string) {
    const { error } = get();
    await get().load(path);
    if (error) set({ error });
  }

  async function runSync(path: string) {
    await flushEditor();
    await settleSaves();
    // A page that cannot be saved is reported where it is. Syncing the old text would hide it.
    if (useProject.getState().saveState === "dirty") return;
    await attempt("syncing", async () => {
      const api = await projectApi();
      unsent = false;
      let report;
      try {
        report = await api.driveSync(path);
      } catch (error) {
        unsent = true;
        // What arrived before the connection dropped is in the folder already.
        stale = true;
        throw error;
      }
      const opened = useProject.getState().opened;
      if (opened?.path === path && report.notices.length > 0) {
        const notices = [...new Set([...(opened.notices ?? []), ...report.notices])];
        useProject.setState({ opened: { ...opened, notices } });
      }
      stale ||= report.changed;
      if (stale) stale = !(await catchUp(path));
      const status = await api.driveStatus(path);
      if (project() === path) set({ status });
    });
  }

  return {
    status: OFF,
    account: "",
    busy: "",
    error: "",
    asking: false,
    code: "",
    async load(path) {
      try {
        set({ status: await (await projectApi()).driveStatus(path ?? null), error: "" });
      } catch (error) {
        set({ status: OFF, error: errorMessage(error) });
      }
    },
    async connect() {
      const done = await attempt("connecting", async () => {
        set({ account: await (await projectApi()).driveConnect() });
      });
      if (done) await get().load(project());
      return done;
    },
    async disconnect() {
      await attempt("connecting", async () => (await projectApi()).driveDisconnect());
      set({ account: "" });
      await get().load(project());
    },
    async turnOn() {
      const path = project();
      if (!path) return;
      const done = await attempt("syncing", async () => {
        set({ asking: await (await projectApi()).driveTurnOn(path) });
      });
      if (!done || get().asking) return;
      await get().load(path);
      await get().sync();
    },
    async turnOff() {
      const path = project();
      if (!path) return;
      await attempt("syncing", async () => (await projectApi()).driveTurnOff(path));
      set({ asking: false });
      await get().load(path);
    },
    unlock(secret) {
      return change(async (api, path) => {
        await api.driveUnlock(path, secret);
        set({ asking: false });
      });
    },
    encrypt(passphrase) {
      return change(async (api, path) => {
        set({ code: await api.driveEncrypt(path, passphrase) });
      });
    },
    decrypt() {
      return change(async (api, path) => {
        await api.driveDecrypt(path);
        set({ code: "" });
      });
    },
    async changePassphrase(passphrase) {
      const path = project();
      if (!path) return false;
      return attempt("syncing", async () => {
        set({ code: await (await projectApi()).drivePassphrase(path, passphrase) });
      });
    },
    codeKept() {
      set({ code: "" });
    },
    sync() {
      const path = project();
      const { connected, on, locked } = get().status;
      if (!path || !connected || !on || locked) return Promise.resolve();
      running ??= runSync(path).finally(() => {
        running = null;
      });
      return running;
    },
    async projects() {
      let found: DriveProject[] = [];
      await attempt("opening", async () => {
        found = await (await projectApi()).driveProjects();
      });
      return found;
    },
    async open(chosen, parentDir, secret) {
      await attempt("opening", async () => {
        const api = await projectApi();
        const path = await api.driveOpen(chosen.folder, chosen.name, parentDir, secret ?? null);
        await useProject.getState().openProject(path);
      });
    },
  };
});

/** Syncs a project while it is open. Does nothing unless the writer turned it on. */
export function watchDrive(path: string): () => void {
  let timer = 0;
  unsent = false;
  stale = false;
  useDrive.setState({ asking: false, code: "" });
  const { load, sync } = useDrive.getState();
  void load(path).then(() => {
    if (useProject.getState().opened?.path === path) void sync();
  });
  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void sync(), AFTER_SAVE);
  };
  // Saves, new scenes, renames and moves all replace one of these.
  const stop = useProject.subscribe((now, before) => {
    if (now.opened?.path !== path) return;
    const saved = now.saveState === "saved" && before.saveState !== "saved";
    if (!saved && now.opened.nodes === before.opened?.nodes) return;
    unsent = true;
    later();
  });
  const look = window.setInterval(() => void sync(), LOOK);
  const onShow = () => {
    // Coming back brings the other device's words. Leaving a phone app sends these.
    if (document.visibilityState === "visible" || unsent) void sync();
  };
  document.addEventListener("visibilitychange", onShow);
  return () => {
    window.clearTimeout(timer);
    window.clearInterval(look);
    document.removeEventListener("visibilitychange", onShow);
    stop();
  };
}

/** Sends the last words before the window closes, without holding it open for long. */
export async function syncBeforeClosing(): Promise<void> {
  if (!unsent) return;
  await Promise.race([
    useDrive.getState().sync(),
    new Promise((done) => window.setTimeout(done, ON_CLOSE)),
  ]);
}
