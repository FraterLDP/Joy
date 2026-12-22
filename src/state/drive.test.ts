import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DriveReport } from "@/data/drive";
import { projectApi } from "@/persistence/api";
import { syncBeforeClosing, useDrive, watchDrive } from "./drive";
import { useProject } from "./project";

const quiet: DriveReport = { sent: 1, received: 0, changed: false, again: false, notices: [] };

async function openBook() {
  await useProject.getState().createProject(`Drive ${crypto.randomUUID()}`);
  const opened = useProject.getState().opened;
  if (!opened) throw new Error("no project");
  return opened.path;
}

describe("Google Drive sync", () => {
  let stop: () => void = () => undefined;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  });
  afterEach(() => {
    stop();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("does nothing until the writer turns it on, then syncs after a save", async () => {
    const path = await openBook();
    const send = vi.spyOn(await projectApi(), "driveSync").mockResolvedValue(quiet);
    stop = watchDrive(path);
    await vi.advanceTimersByTimeAsync(20_000);
    useProject.setState({ saveState: "dirty" });
    useProject.setState({ saveState: "saved" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(send).not.toHaveBeenCalled();

    await useDrive.getState().connect();
    await useDrive.getState().turnOn();
    expect(send).toHaveBeenCalledTimes(1);
    useProject.setState({ saveState: "dirty" });
    useProject.setState({ saveState: "saved" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(send).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("shows what arrived, and says so when two devices disagreed", async () => {
    const path = await openBook();
    const api = await projectApi();
    await useDrive.getState().connect();
    stop = watchDrive(path);
    const scene = useProject.getState().scene;
    if (!scene) throw new Error("no scene");
    vi.spyOn(api, "driveSync").mockImplementation(async () => {
      const node = useProject.getState().opened?.nodes.find((item) => item.id === scene.id);
      if (!node) throw new Error("no node");
      await api.writeScene(path, scene.id, "Written on the phone.", 4, null, [], node);
      return { ...quiet, changed: true, notices: ["Both changed it."] };
    });
    await useDrive.getState().turnOn();
    expect(useProject.getState().scene?.body).toBe("Written on the phone.");
    expect(useProject.getState().opened?.notices).toContain("Both changed it.");
  });

  it("asks for the passphrase of an encrypted project, and does not sync without it", async () => {
    const path = await openBook();
    const api = await projectApi();
    await useDrive.getState().connect();
    stop = watchDrive(path);
    expect(await useDrive.getState().encrypt("copper lantern quiet river")).toBe(true);
    expect(useDrive.getState().code).not.toBe("");
    expect(useDrive.getState().status.encrypted).toBe(true);
    useDrive.getState().codeKept();
    expect(useDrive.getState().code).toBe("");
    await useDrive.getState().turnOff();

    const send = vi.spyOn(api, "driveSync").mockResolvedValue(quiet);
    await useDrive.getState().turnOn();
    expect(useDrive.getState().asking).toBe(true);
    expect(await useDrive.getState().unlock("something else")).toBe(false);
    expect(useDrive.getState().error).toContain("not the passphrase");
    expect(send).not.toHaveBeenCalled();
    expect(await useDrive.getState().unlock("copper lantern quiet river")).toBe(true);
    expect(useDrive.getState().asking).toBe(false);
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
  });

  it("keeps an unsent change for later, and closing waits only a moment for it", async () => {
    const path = await openBook();
    const api = await projectApi();
    await useDrive.getState().connect();
    stop = watchDrive(path);
    const send = vi.spyOn(api, "driveSync").mockRejectedValue(new Error("No connection."));
    await useDrive.getState().turnOn();
    expect(useDrive.getState().error).toBe("No connection.");
    send.mockReturnValue(new Promise(() => undefined));
    let closed = false;
    void syncBeforeClosing().then(() => (closed = true));
    await vi.advanceTimersByTimeAsync(7_000);
    expect(closed).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(closed).toBe(true);
  });
});
