import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { projectApi } = await import("@/persistence/api");
const { prepareToClose } = await import("./closeWindow");
const { registerEditor, registerPending } = await import("./editorBridge");
const { useProject } = await import("./project");

let release = () => undefined as void;

async function open() {
  const api = await projectApi();
  const opened = await api.createProject("/", `Window ${crypto.randomUUID()}`);
  const node = opened.nodes.find((item) => item.kind === "scene");
  if (!node) throw new Error("A new project has a scene.");
  const scene = await api.readScene(opened.path, node.id);
  useProject.setState({ opened, scene, error: null, saveState: "saved" });
  release = registerEditor({
    sceneId: node.id,
    flush: async () => {
      await useProject.getState().saveScene(node.id, "The last words.", 3, null, [], [""]);
    },
    hold: () => undefined,
  });
  return { api, opened, node };
}

describe("closing the window", () => {
  beforeEach(() => useProject.setState({ opened: null, error: null, saveState: "saved" }));
  afterEach(() => {
    release();
    vi.restoreAllMocks();
  });

  it.each(["classic", "pioneer"])("is permitted in %s", (edition) => {
    const file = `src-tauri/capabilities/${edition}/${edition}.json`;
    const capability = JSON.parse(readFileSync(file, "utf8")) as { permissions: unknown[] };
    // Listening for the close request makes the window wait for destroy().
    expect(capability.permissions).toContain("core:window:allow-destroy");
  });

  it("closes when no project is open", async () => {
    expect(await prepareToClose()).toBe(true);
  });

  it("saves the last words before the backup", async () => {
    const { api, opened, node } = await open();
    let atBackup = "";
    vi.spyOn(api, "runAutoBackup").mockImplementation(async () => {
      atBackup = (await api.readScene(opened.path, node.id)).body;
      return null;
    });
    const page = vi.fn(async () => undefined);
    registerPending(page);
    expect(await prepareToClose()).toBe(true);
    expect(atBackup).toBe("The last words.");
    expect(page).toHaveBeenCalledOnce();
  });

  it("closes when the backup fails", async () => {
    const { api } = await open();
    vi.spyOn(api, "runAutoBackup").mockRejectedValue(new Error("The folder is gone."));
    expect(await prepareToClose()).toBe(true);
  });

  it("stays open once when the save fails, then lets the writer leave", async () => {
    const { api } = await open();
    vi.spyOn(api, "writeScene").mockRejectedValue(new Error("The disk is full."));
    expect(await prepareToClose()).toBe(false);
    expect(useProject.getState().error).toContain("The disk is full.");
    expect(await prepareToClose()).toBe(true);
  });
});
