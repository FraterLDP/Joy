import type { ProjectAi } from "@/data/types";
import type { AiMessage, AiPacket, SendOptions } from "@/data/aiPolicy";

export type ChatOptions = SendOptions;

export const DEFAULT_SYSTEM =
  "You are helping a novelist with their own project. Use only the project text below. Cite entry, scene, or library document titles you used. Do not invent prose for the manuscript.";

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
  const messages: AiMessage[] = [
    ...(packet.history ?? []),
    { role: "user", content: `${packet.purpose}\n${packet.prompt}` },
  ];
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
          messages: [{ role: "system", content: system }, ...messages],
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
      messages,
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
      messages,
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
          messages,
        }),
      },
      options.signal,
    );
    const body = (await response.json()) as { content?: { text?: string }[] };
    return body.content?.map((part) => part.text ?? "").join("") ?? "";
  }
  if (options.host === "gemini") {
    if (!options.apiKey) throw new Error("Add your Gemini key in Settings, under AI.");
    const model = geminiModelId(options.model);
    const generationConfig: Record<string, unknown> = {};
    if (packet.maxTokens) generationConfig.maxOutputTokens = packet.maxTokens;
    if (packet.json) generationConfig.responseMimeType = "application/json";
    const response = await call(
      fetcher,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": options.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((message) => ({
            role: message.role === "assistant" ? "model" : "user",
            parts: [{ text: message.content }],
          })),
          ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
        }),
      },
      options.signal,
    );
    const body = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    };
    return (
      body.candidates?.[0]?.content?.parts
        ?.filter((part) => !part.thought)
        .map((part) => part.text ?? "")
        .join("") ?? ""
    );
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
  const response = await call(
    fetcher,
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: system }, ...messages],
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
    response = await fetcher(url, { ...init, redirect: "error", signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(
      url.startsWith("http://127.0.0.1")
        ? "The model server on this computer did not answer. Is Ollama or LM Studio running?"
        : "Could not reach the model's company. Check the internet connection.",
    );
  }
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as {
    error?: {
      code?: string | number;
      status?: string;
      message?: string;
      details?: { reason?: string }[];
    };
  } | null;
  if (
    response.status === 402 ||
    /quota|credit balance|billing/i.test(String(body?.error?.code ?? "")) ||
    /credit balance|insufficient quota/i.test(body?.error?.message ?? "")
  ) {
    throw new Error(
      "The provider is out of credit. Check billing in your provider account, then retry.",
    );
  }
  if (
    response.status === 401 ||
    response.status === 403 ||
    (response.status === 400 &&
      /api key not valid|api_key_invalid/i.test(body?.error?.message ?? ""))
  )
    throw new Error(
      "The provider turned the key down. Check your API key and model permissions in AI settings.",
    );
  if (response.status === 400 && url.startsWith("https://generativelanguage.googleapis.com/")) {
    if (body?.error?.details?.some(({ reason }) => reason === "API_KEY_INVALID")) {
      throw new Error("Google rejected the Gemini API key. Check it in AI settings.");
    }
    if (/billing|paid plan/i.test(body?.error?.message ?? "")) {
      throw new Error(
        "Gemini requires billing for this request. Check the project attached to your API key in Google AI Studio.",
      );
    }
    if (body?.error?.status === "FAILED_PRECONDITION") {
      throw new Error(
        "Gemini could not run this request. Check your Google AI Studio project, region, and billing settings.",
      );
    }
    if (/context length|input token|token limit/i.test(body?.error?.message ?? "")) {
      throw new Error(
        "Gemini rejected the amount of text. Try a smaller manuscript scope or start a new conversation.",
      );
    }
    throw new Error(
      "Gemini rejected the request (400). Check that the model ID supports text generation and try a new chat with a smaller manuscript scope.",
    );
  }
  if (response.status === 404) throw new Error("That model was not found. Check the model name.");
  if (response.status === 429)
    throw new Error("The provider is limiting requests. Wait a moment and retry.");
  throw new Error(`The model server answered with an error (${response.status}).`);
}
export function geminiModelId(value: string): string {
  const model = value.trim().replace(/^models\//, "");
  if (!/^[a-z0-9]+(?:-[a-z0-9.]+)+$/.test(model)) {
    throw new Error(
      "Enter a Gemini API model ID in AI settings, for example gemini-3.5-flash-lite.",
    );
  }
  return model;
}

export function checkModel(ai: ProjectAi) {
  const local = ai.host === "ollama" || ai.host === "lmstudio";
  const cloud = ai.host === "anthropic" || ai.host === "openai" || ai.host === "gemini";
  if (ai.privacy === "vault" && local && ai.model.trim()) return;
  if (ai.privacy === "connected" && cloud && ai.model.trim()) {
    if (ai.host === "gemini") geminiModelId(ai.model);
    return;
  }
  throw new Error(
    ai.privacy === "vault"
      ? "Choose an Ollama or LM Studio model in AI settings."
      : "Choose an Anthropic, OpenAI, or Gemini model in AI settings.",
  );
}
