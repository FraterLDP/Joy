import { useEffect } from "react";
import { isTauri } from "@/persistence/api";
import { useProject } from "@/state/project";

/**
 * Keeps the connector pointed at the project open in Joy, so Claude Desktop reads
 * whichever book you are working on. A project in Sanctuary is never shared.
 */
export function useFollowProject() {
  const path = useProject((state) => state.opened?.path ?? null);
  const sealed = useProject((state) => state.opened?.manifest.ai?.sanctuary ?? false);
  useEffect(() => {
    if (!isTauri()) return;
    void invokeFollow("claude_desktop_follow", { project: path, sealed }).catch(() => undefined);
  }, [path, sealed]);
}

async function invokeFollow(command: string, args: Record<string, unknown>) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command, args);
}
