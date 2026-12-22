import { describe, expect, it } from "vitest";
import { projectApi } from "@/persistence/api";
import { useProject } from "./project";

describe("restoring a backup", () => {
  it("backs up on close and opens an old copy beside the project", async () => {
    const name = `Lost ${crypto.randomUUID()}`;
    await useProject.getState().createProject(name);
    const first = useProject.getState().opened!;
    const scene = first.nodes.find((node) => node.kind === "scene")!;
    const api = await projectApi();
    await api.writeScene(first.path, scene.id, "The good words.", 3, null, [], scene);
    await useProject.getState().closeProject();
    expect(useProject.getState().opened).toBeNull();
    const [saved] = await api.listBackups(first.path);
    await api.writeScene(first.path, scene.id, "Ruined.", 1, null, [], scene);

    await useProject.getState().restoreBackup(saved!.path);
    const back = useProject.getState().opened!;
    expect(back.path).not.toBe(first.path);
    expect(back.manifest.name).toContain(`${name} restored`);
    expect((await api.readScene(back.path, scene.id)).body).toBe("The good words.");
    expect((await api.readScene(first.path, scene.id)).body).toBe("Ruined.");
  });

  it("clears a notice once it is read", () => {
    const opened = useProject.getState().opened!;
    useProject.setState({ opened: { ...opened, notices: ["One", "Two"] } });
    useProject.getState().dismissNotice("One");
    expect(useProject.getState().opened?.notices).toEqual(["Two"]);
  });
});
