import type { ProjectAi } from "@/data/types";
import type { PlanModel } from "./chatgpt";

export type ChatTarget =
  | { kind: "configured"; key: string; label: string }
  | { kind: "chatgpt"; key: string; label: string; model: string; account: string };

const labels: Partial<Record<ProjectAi["host"], string>> = {
  anthropic: "Claude",
  openai: "OpenAI API",
  gemini: "Gemini",
  ollama: "Ollama",
  lmstudio: "LM Studio",
};

export function chatTargets(
  ai: ProjectAi,
  account: string | null,
  models: PlanModel[],
): ChatTarget[] {
  if (ai.sanctuary || ai.privacy === "off") return [];
  const targets: ChatTarget[] = [];
  const host = labels[ai.host];
  const local = ai.host === "ollama" || ai.host === "lmstudio";
  if (host && ai.model.trim() && (ai.privacy === "vault" ? local : !local)) {
    targets.push({ kind: "configured", key: "configured", label: host + " · " + ai.model });
  }
  if (ai.privacy === "connected" && account) {
    targets.push(
      ...models.map((model): ChatTarget => ({
        kind: "chatgpt",
        key: JSON.stringify([account, model.slug]),
        label: "ChatGPT · " + model.display_name,
        model: model.slug,
        account,
      })),
    );
  }
  return targets;
}

/** How a model is named in the project's record, the same as in the chat's list. */
export function modelLabel(host: ProjectAi["host"], model: string): string {
  return `${labels[host] ?? host} · ${model}`;
}
