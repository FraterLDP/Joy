import type { AiHost, AiMessage, AiPacket } from "@/data/aiPolicy";
import type { ProjectAi } from "@/data/types";

export interface ChatOptions {
  host: AiHost;
  model: string;
  apiKey: string | null;
  signal?: AbortSignal;
}

type Fetcher = typeof fetch;

export async function listLocalModels(
  host: "ollama" | "lmstudio",
  fetcher: Fetcher,
): Promise<string[]> {
  if (host === "ollama") {
    const response = await fetcher("http://127.0.0.1:11434/api/tags");
    const body = (await response.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((model) => model.name).filter(Boolean);
  }
  const response = await fetcher("http://127.0.0.1:1234/v1/models");
  const body = (await response.json()) as { data?: { id: string }[] };
  return (body.data ?? []).map((model) => model.id).filter(Boolean);
}

export async function completeChat(
  packet: AiPacket,
  options: ChatOptions,
  fetcher: Fetcher,
): Promise<string> {
  const system = `You are helping a novelist with their own project. Use only the project text below. Cite entry or scene titles you used. Do not invent prose for the manuscript.\n\n${packet.sentText}`;
  const messages: AiMessage[] = [
    ...(packet.history ?? []),
    { role: "user", content: `${packet.purpose}\n${packet.prompt}` },
  ];
  if (options.host === "ollama") {
    const response = await fetcher("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      redirect: "error",
      signal: options.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        stream: false,
        messages: [{ role: "system", content: system }, ...messages],
      }),
    });
    await checkResponse(response);
    const body = (await response.json()) as { message?: { content?: string } };
    return body.message?.content ?? "";
  }
  if (options.host === "lmstudio") {
    return openaiStyle(
      "http://127.0.0.1:1234/v1/chat/completions",
      null,
      options.model,
      system,
      messages,
      fetcher,
      options.signal,
    );
  }
  if (options.host === "openai") {
    return openaiStyle(
      "https://api.openai.com/v1/chat/completions",
      options.apiKey,
      options.model,
      system,
      messages,
      fetcher,
      options.signal,
    );
  }
  if (options.host === "anthropic") {
    const response = await fetcher("https://api.anthropic.com/v1/messages", {
      method: "POST",
      redirect: "error",
      signal: options.signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": options.apiKey ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: options.model,
        max_tokens: 800,
        system,
        messages,
      }),
    });
    await checkResponse(response);
    const body = (await response.json()) as { content?: { text?: string }[] };
    return body.content?.map((part) => part.text ?? "").join("") ?? "";
  }
  throw new Error("Choose a model first.");
}

async function openaiStyle(
  url: string,
  apiKey: string | null,
  model: string,
  system: string,
  messages: AiMessage[],
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const response = await fetcher(url, {
    method: "POST",
    redirect: "error",
    signal,
    headers,
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, ...messages],
    }),
  });
  await checkResponse(response);
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

async function checkResponse(response: Response) {
  if (response.ok) return;
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  if (
    response.status === 402 ||
    /quota|credit balance|billing/i.test(body?.error?.code ?? "") ||
    /credit balance|insufficient quota/i.test(body?.error?.message ?? "")
  ) {
    throw new Error(
      "The provider is out of credit. Check billing in your provider account, then retry.",
    );
  }
  if ([401, 403].includes(response.status)) {
    throw new Error(
      "The provider rejected access. Check your API key and model permissions in AI settings.",
    );
  }
  if (response.status === 429)
    throw new Error("The provider is limiting requests. Wait a moment and retry.");
  throw new Error(
    `The model returned an error (${response.status}). Check the model name and try again.`,
  );
}

export function checkModel(ai: ProjectAi) {
  const local = ai.host === "ollama" || ai.host === "lmstudio";
  const cloud = ai.host === "anthropic" || ai.host === "openai";
  if (ai.privacy === "vault" && local && ai.model.trim()) return;
  if (ai.privacy === "connected" && cloud && ai.model.trim()) return;
  throw new Error(
    ai.privacy === "vault"
      ? "Choose an Ollama or LM Studio model in AI settings."
      : "Choose an Anthropic or OpenAI model in AI settings.",
  );
}
