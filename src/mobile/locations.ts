import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "@/persistence/api";
export type ProjectLocation =
  | { kind: "path" | "local" | "icloud"; path: string }
  | { kind: "android-tree"; path: string; tree: string };
export function locationFor(path: string): ProjectLocation {
  const stored = localStorage.getItem("joy-location:" + path);
  return stored ? JSON.parse(stored) : { kind: "path", path };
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
