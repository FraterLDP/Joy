import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { CompareView } from "@/components/CompareView";
import { decodeBase64 } from "@/lib/base64";
import { useProject } from "@/state/project";
import { afterWrite } from "./locations";
export const useConflicts = create<{ path: string; items: string[] }>(() => ({
  path: "",
  items: [],
}));
export function Conflicts({ path }: { path: string }) {
  const pending = useConflicts();
  const [pair, setPair] = useState<{ archive: string; main: string; copy: string } | null>(null);
  if (pending.path !== path || !pending.items.length) return null;
  const archive = pending.items[0];
  const title = archive.split("/").pop();
  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (e) {
      useProject.setState({ error: String(e) });
    }
  }
  async function keep(useCopy: boolean) {
    if (!pair) return;
    await invoke("resolve_conflict", {
      path,
      archive: pair.archive,
      expected: pair.main,
      replacement: useCopy ? pair.copy : null,
    });
    await afterWrite(path);
    setPair(null);
    await useProject.getState().openProject(path);
  }
  const preview = (s: string) => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64(s));
    } catch {
      return "Binary file · " + decodeBase64(s).length + " bytes";
    }
  };
  return pair ? (
    <div className="conflict-preview">
      <CompareView
        label={"Two versions of " + title}
        before={preview(pair.main)}
        after={preview(pair.copy)}
        onBack={() => setPair(null)}
        onRestore={() => void run(() => keep(true))}
        restoreLabel="Keep this one"
      />
      <button onClick={() => void run(() => keep(false))}>Keep current version</button>
    </div>
  ) : (
    <p className="banner">
      Two versions of {title}{" "}
      <button
        onClick={() =>
          void run(async () => {
            const [copy, main] = await invoke<[string, string]>("conflict_contents", {
              path,
              archive,
            });
            setPair({ archive, copy, main });
          })
        }
      >
        Compare
      </button>
    </p>
  );
}
