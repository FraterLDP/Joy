import { defaultProjectAi, type ProjectAi } from "./types";

/**
 * The first-run choice becomes the project's privacy mode.
 * Vault stays on this computer (Ollama or LM Studio). Connected uses the writer's own keys.
 * Off and skip leave AI off.
 */
export function aiForFirstRun(choice: string | null): ProjectAi | null {
  if (choice === "vault") return { ...defaultProjectAi(), privacy: "vault" };
  if (choice === "connected") return { ...defaultProjectAi(), privacy: "connected" };
  return null;
}
