import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/persistence/api";
import { useProject } from "@/state/project";
import { rememberLocation, type ProjectLocation } from "./locations";

export function CloudProjects({ name }: { name: string }) {
  const [cloud, setCloud] = useState<{ path: string; projects: string[] } | null>(null);
  const state = useProject();
  const android = /Android/i.test(navigator.userAgent);
  async function task(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      useProject.setState({ error: String(e) });
    }
  }
  async function choose() {
    if (!isTauri()) {
      useProject.setState({ error: "Open Joy on your phone to use a shared folder." });
      return;
    }
    if (android) {
      const choice = await invoke<ProjectLocation | null>("pick_tree");
      if (choice) {
        rememberLocation(choice);
        await state.openProject(choice.path);
      }
    } else {
      const result = await invoke<{ path: string; projects: string[] }>(
        "plugin:joy-storage|cloud_root",
      );
      rememberLocation({ kind: "icloud", path: result.path });
      setCloud(result);
    }
  }
  return (
    <section>
      <button className="ghost" onClick={() => void task(choose)}>
        {android ? "Choose a folder" : "Open from iCloud Drive"}
      </button>
      {cloud && (
        <>
          <h2>iCloud Drive · Joy</h2>
          {cloud.projects.map((path) => (
            <button
              key={path}
              onClick={() =>
                void task(async () => {
                  rememberLocation({ kind: "icloud", path });
                  await state.openProject(path);
                })
              }
            >
              {path.split("/").pop()}
            </button>
          ))}
          <button
            onClick={() =>
              void task(async () => {
                await state.createProject(name, cloud.path);
                const p = useProject.getState().opened;
                if (p) rememberLocation({ kind: "icloud", path: p.path });
              })
            }
          >
            New project in iCloud Drive
          </button>
        </>
      )}
    </section>
  );
}
