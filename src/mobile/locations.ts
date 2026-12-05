import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/persistence/api";
export type ProjectLocation =
  | { kind: "path" | "local" | "icloud"; path: string }
  | { kind: "android-tree"; path: string; tree: string };
export function locationFor(path: string): ProjectLocation {
  const stored = localStorage.getItem("joy-location:" + path);
  if (stored) {
    const location = JSON.parse(stored) as ProjectLocation;
    if (location.path !== path) throw Error("The recent project location has changed.");
    return location;
  }
  return { kind: "path", path };
}
export function rememberLocation(location: ProjectLocation) {
  localStorage.setItem("joy-location:" + location.path, JSON.stringify(location));
}
export async function localRoot(): Promise<string> {
  if (!isTauri()) return "/projects";
  return invoke("mobile_local_root");
}
export async function prepareLocation(path: string) {
  const location = locationFor(path);
  if (location.kind === "android-tree") await invoke("mirror_tree", { path });
  if (location.kind === "icloud") await invoke("plugin:joy-storage|hydrate", { path });
}
export async function afterWrite(path: string) {
  if (locationFor(path).kind === "android-tree") await invoke("mirror_tree", { path });
}

export async function coordinated<T>(path: string, writing: boolean, action: () => Promise<T>) {
  if (locationFor(path).kind !== "icloud") return action();
  const lease = await invoke<{ ticket: string }>("plugin:joy-storage|begin_access", {
    path,
    writing,
  });
  try {
    return await action();
  } finally {
    await invoke("plugin:joy-storage|end_access", lease);
  }
}
