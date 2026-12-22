import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { create } from "zustand";
import { packetTouchesSeal, type AiPacket } from "@/data/aiPolicy";
import { errorMessage } from "@/lib/message";
import { isTauri } from "@/persistence/api";
import { countWords } from "@/data/words";
import { recordHere } from "@/state/aiRecord";
import { useProject } from "@/state/project";
import { DEFAULT_SYSTEM } from "./providers";

interface Account {
  clientId: string;
  label: string;
}
interface Status {
  active: Account | null;
  saved: Account[];
}
export interface PlanModel {
  slug: string;
  display_name: string;
}

const empty: Status = { active: null, saved: [] };
type Phase = "loading" | "signing-in" | "signing-out" | "models" | "idle";
interface ChatGptState extends Status {
  models: PlanModel[];
  ready: boolean;
  phase: Phase;
  message: string;
}

export const useChatGpt = create<ChatGptState>(() => ({
  ...empty,
  models: [],
  ready: false,
  phase: "idle",
  message: "",
}));

async function syncStatus(status: Status) {
  useChatGpt.setState({
    ...status,
    models: [],
    phase: status.active ? "models" : "idle",
    ready: true,
  });
  if (status.active) {
    const account = status.active.clientId;
    try {
      const models = await invoke<PlanModel[]>("chatgpt_models", { account });
      useChatGpt.setState({
        models,
        phase: "idle",
        message: models.length ? "" : "No ChatGPT models are available to this account.",
      });
    } catch (error) {
      useChatGpt.setState({ phase: "idle", message: errorMessage(error) });
    }
  }
}

export async function refreshChatGpt() {
  if (!isTauri() || useChatGpt.getState().phase !== "idle") return;
  useChatGpt.setState({ phase: "loading", message: "" });
  try {
    await syncStatus(await invoke<Status>("chatgpt_status"));
  } catch (error) {
    useChatGpt.setState({ ready: true, phase: "idle", message: errorMessage(error) });
  }
}

export function useLoadChatGpt() {
  useEffect(() => {
    if (!useChatGpt.getState().ready) void refreshChatGpt();
  }, []);
}

export async function connectChatGpt(clientId: string | null) {
  if (useChatGpt.getState().phase !== "idle") return;
  useChatGpt.setState({ phase: "signing-in", message: "" });
  try {
    await syncStatus(await invoke<Status>("chatgpt_sign_in", { clientId }));
  } catch (error) {
    useChatGpt.setState({ phase: "idle", message: errorMessage(error) });
  }
}

export async function disconnectChatGpt() {
  if (useChatGpt.getState().phase !== "idle") return;
  useChatGpt.setState({ phase: "signing-out", message: "" });
  try {
    const revoked = await invoke<boolean>("chatgpt_sign_out");
    await syncStatus(await invoke<Status>("chatgpt_status"));
    if (!revoked)
      useChatGpt.setState({
        message:
          "Signed out of Joy. To revoke the remote session, disconnect Joy in ChatGPT Settings.",
      });
  } catch (error) {
    useChatGpt.setState({ phase: "idle", message: errorMessage(error) });
  }
}

export async function completeWithChatGpt(
  packet: AiPacket,
  target: { account: string; model: string },
  projectPath: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const opened = useProject.getState().opened;
  if (
    packetTouchesSeal(opened?.nodes ?? [], packet.citations, opened?.manifest.ai?.sealedChapters)
  ) {
    throw new Error("A chapter in this request is set to Never use AI. Nothing was sent.");
  }
  if (useChatGpt.getState().active?.clientId !== target.account) {
    throw new Error("The active ChatGPT account changed. Review your message again.");
  }
  recordHere({
    kind: "asked",
    task: packet.purpose,
    model: `ChatGPT · ${target.model}`,
    words: countWords(packet.sentText) + countWords(packet.prompt),
  });
  const requestId = crypto.randomUUID();
  const stop = () => void invoke("chatgpt_stop", { requestId }).catch(() => {});
  const result = invoke<string>("chatgpt_complete", {
    requestId,
    account: target.account,
    projectPath,
    model: target.model,
    instructions: (packet.system ?? DEFAULT_SYSTEM) + "\n\n" + packet.sentText,
    input: [
      ...(packet.history ?? []),
      { role: "user", content: packet.purpose + "\n" + packet.prompt },
    ],
  });
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await result;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
