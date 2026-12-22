import { describe, expect, it } from "vitest";
import type { FocusSession } from "@/data/focus";

const { projectApi } = await import("@/persistence/api");
const { useProject } = await import("./project");
const { useWorld } = await import("./world");
const { useUi } = await import("./ui");

describe("closeProject", () => {
  it("returns to the welcome screen and leaves the sentence in the folder", async () => {
    const api = await projectApi();
    const opened = await api.createProject("/", `Close ${Date.now()}`);
    const sceneNode = opened.nodes.find((node) => node.kind === "scene");
    if (!sceneNode) throw new Error("A new project has a scene.");
    await api.writeScene(opened.path, sceneNode.id, "The lamp stayed lit.", 4, null, [], sceneNode);
    const fresh = await api.openProject(opened.path);
    const scene = await api.readScene(fresh.path, sceneNode.id);
    const focus: FocusSession = {
      mode: "drafting",
      end: "manual",
      target: 1,
      startedWords: 0,
      startedAt: 1,
    };
    useProject.setState({ opened: fresh, scene, busy: false, error: null });
    useUi.setState({
      focus,
      opening: true,
      report: { words: 4, names: [{ name: "Ada", entryType: "character" }] },
    });
    await useWorld.getState().load(fresh.path);

    await useProject.getState().closeProject();

    expect(useProject.getState().opened).toBeNull();
    expect(useProject.getState().scene).toBeNull();
    expect(useProject.getState().busy).toBe(false);
    expect(useWorld.getState().path).toBeNull();
    expect(useUi.getState().focus).toBeNull();
    expect(useUi.getState().opening).toBe(false);
    expect(useUi.getState().report).toBeNull();
    const again = await api.readScene(fresh.path, sceneNode.id);
    expect(again.body).toContain("The lamp stayed lit.");
  });
});
