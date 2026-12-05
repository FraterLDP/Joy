import type { AiPacket, SendOptions } from "@/data/aiPolicy";

export type ChatOptions = SendOptions;

export const DEFAULT_SYSTEM =
  "You are helping a novelist with their own project. Use only the project text below. Cite entry or scene titles you used. Do not invent prose for the manuscript.";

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
  const system = `${packet.system ?? DEFAULT_SYSTEM}\n\n${packet.sentText}`;
  const user = `${packet.purpose}\n${packet.prompt}`;
  if (!options.model.trim()) throw new Error("Choose a model in Settings, under AI.");
  if (options.host === "ollama") {
    const response = await call(
      fetcher,
      "http://127.0.0.1:11434/api/chat",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: options.model,
          stream: false,
          ...(packet.json ? { format: "json" } : {}),
          ...(packet.contextTokens ? { options: { num_ctx: packet.contextTokens } } : {}),
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      },
      options.signal,
    );
    const body = (await response.json()) as { message?: { content?: string } };
    return body.message?.content ?? "";
  }
  if (options.host === "lmstudio") {
    return openaiStyle(
      "http://127.0.0.1:1234/v1/chat/completions",
      null,
      options.model,
      system,
      user,
      fetcher,
      options.signal,
    );
  }
  if (options.host === "openai") {
    if (!options.apiKey) throw new Error("Add your OpenAI key in Settings, under AI.");
    return openaiStyle(
      "https://api.openai.com/v1/chat/completions",
      options.apiKey,
      options.model,
      system,
      user,
      fetcher,
      options.signal,
    );
  }
  if (options.host === "anthropic") {
    if (!options.apiKey) throw new Error("Add your Anthropic key in Settings, under AI.");
    const response = await call(
      fetcher,
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": options.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: packet.maxTokens ?? 800,
          system,
          messages: [{ role: "user", content: user }],
        }),
      },
      options.signal,
    );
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
  user: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const response = await call(
    fetcher,
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    },
    signal,
  );
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

/** Fetch with a plain-language error when the server says no or cannot be reached. */
async function call(
  fetcher: Fetcher,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(url, signal ? { ...init, signal } : init);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(
      url.startsWith("http://127.0.0.1")
        ? "The model server on this computer did not answer. Is Ollama or LM Studio running?"
        : "Could not reach the model's company. Check the internet connection.",
    );
  }
  if (response.ok) return response;
  if (response.status === 401 || response.status === 403)
    throw new Error(
      "The model's company turned the key down. Check the key in Settings, under AI.",
    );
  if (response.status === 404) throw new Error("That model was not found. Check the model name.");
  if (response.status === 429)
    throw new Error("The model's company says to slow down. Wait a minute and try again.");
  throw new Error(`The model server answered with an error (${response.status}).`);
}
