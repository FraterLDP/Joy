import type { ProjectAi } from "@/data/types";
import type { AiHost, AiMessage, AiPacket, AiReply, SendOptions } from "@/data/aiPolicy";
import { readStream, readWhole } from "./replies";

export type ChatOptions = SendOptions;

export const DEFAULT_SYSTEM =
  "You are helping a novelist with their own project. Use only the project text below. Cite entry, scene, or library document titles you used. Do not invent prose for the manuscript.";

type Fetcher = typeof fetch;

const OLLAMA = "http://127.0.0.1:11434";
const LM_STUDIO = "http://127.0.0.1:1234";
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
/** Room kept for the reply when Joy sizes a local model's window. */
const REPLY_TOKENS = 2048;
const SMALLEST_WINDOW = 8192;

/** OpenAI lists every kind of model together. These do not chat. */
const NOT_CHAT =
  /embedding|whisper|tts|dall-e|image|audio|realtime|moderation|transcribe|sora|davinci|babbage|instruct/i;

export async function listModels(
  host: AiHost,
  apiKey: string | null,
  fetcher: Fetcher,
): Promise<string[]> {
  if (host === "ollama") {
    const response = await call(fetcher, `${OLLAMA}/api/tags`, {});
    const body = (await response.json()) as { models?: { name: string }[] };
    return (body.models ?? []).map((model) => model.name).filter(Boolean);
  }
  if (host === "lmstudio") {
    const response = await call(fetcher, `${LM_STUDIO}/v1/models`, {});
    const body = (await response.json()) as { data?: { id: string }[] };
    return (body.data ?? []).map((model) => model.id).filter(Boolean);
  }
  if (host === "openai") {
    const response = await call(fetcher, "https://api.openai.com/v1/models", {
      headers: { authorization: `Bearer ${needKey(host, apiKey)}` },
    });
    const body = (await response.json()) as { data?: { id: string; created?: number }[] };
    return (body.data ?? [])
      .filter((model) => !NOT_CHAT.test(model.id))
      .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
      .map((model) => model.id);
  }
  if (host === "anthropic") {
    const response = await call(fetcher, "https://api.anthropic.com/v1/models?limit=1000", {
      headers: { "x-api-key": needKey(host, apiKey), "anthropic-version": "2023-06-01" },
    });
    const body = (await response.json()) as { data?: { id: string }[] };
    return (body.data ?? []).map((model) => model.id);
  }
  if (host === "gemini") {
    const response = await call(fetcher, `${GEMINI}?pageSize=1000`, {
      headers: { "x-goog-api-key": needKey(host, apiKey) },
    });
    const body = (await response.json()) as {
      models?: { name: string; supportedGenerationMethods?: string[] }[];
    };
    return (body.models ?? [])
      .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
      .map((model) => model.name.replace(/^models\//, ""));
  }
  return [];
}

function needKey(host: "openai" | "anthropic" | "gemini", apiKey: string | null): string {
  const name = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini" }[host];
  if (!apiKey) throw new Error(`Add your ${name} key in Settings, under AI.`);
  return apiKey;
}

/** The most this Ollama model can read, or null when Ollama does not say. */
async function ollamaLimit(
  model: string,
  fetcher: Fetcher,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    const response = await fetcher(`${OLLAMA}/api/show`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model }),
      redirect: "error",
      signal,
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { model_info?: Record<string, unknown> };
    const limit = Object.entries(body.model_info ?? {}).find(([key]) =>
      key.endsWith(".context_length"),
    )?.[1];
    return typeof limit === "number" && limit > 0 ? limit : null;
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
}

/**
 * The window to ask Ollama for. Without one, Ollama uses its default and drops the start of a long
 * request without saying so. The sizes double, so a growing chat does not reload the model each turn.
 */
export function ollamaWindow(chars: number, asked: number | undefined, limit: number | null) {
  // Three characters a token is on the safe side for English prose.
  const need = Math.ceil(chars / 3) + REPLY_TOKENS;
  if (limit !== null && need > limit) {
    throw new Error(
      `This is more text than the model can read at once (about ${need.toLocaleString("en")} tokens, and it takes ${limit.toLocaleString("en")}). Choose a smaller scope, start a new chat, or use a model with a longer context.`,
    );
  }
  let size = Math.max(SMALLEST_WINDOW, asked ?? 0);
  while (size < need) size *= 2;
  return limit === null ? size : Math.min(size, limit);
}

export async function completeChat(
  packet: AiPacket,
  options: ChatOptions,
  fetcher: Fetcher,
): Promise<AiReply> {
  const { host, onText, signal } = options;
  const system = `${packet.system ?? DEFAULT_SYSTEM}\n\n${packet.sentText}`;
  const messages: AiMessage[] = [
    ...(packet.history ?? []),
    { role: "user", content: `${packet.purpose}\n${packet.prompt}` },
  ];
  if (!options.model.trim()) throw new Error("Choose a model in Settings, under AI.");
  const post = async (url: string, headers: Record<string, string>, body: unknown) => {
    const response = await call(
      fetcher,
      url,
      {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      },
      signal,
    );
    return onText ? readStream(host, response, onText, signal) : readWhole(host, response);
  };

  if (host === "ollama") {
    const chars = messages.reduce((sum, message) => sum + message.content.length, system.length);
    const limit = await ollamaLimit(options.model, fetcher, signal);
    return post(
      `${OLLAMA}/api/chat`,
      {},
      {
        model: options.model,
        stream: Boolean(onText),
        ...(packet.json ? { format: "json" } : {}),
        options: { num_ctx: ollamaWindow(chars, packet.contextTokens, limit) },
        messages: [{ role: "system", content: system }, ...messages],
      },
    );
  }
  if (host === "lmstudio" || host === "openai") {
    return post(
      host === "openai"
        ? "https://api.openai.com/v1/chat/completions"
        : `${LM_STUDIO}/v1/chat/completions`,
      host === "openai" ? { authorization: `Bearer ${needKey(host, options.apiKey)}` } : {},
      {
        model: options.model,
        ...(onText ? { stream: true } : {}),
        messages: [{ role: "system", content: system }, ...messages],
      },
    );
  }
  if (host === "anthropic") {
    return post(
      "https://api.anthropic.com/v1/messages",
      { "x-api-key": needKey(host, options.apiKey), "anthropic-version": "2023-06-01" },
      {
        model: options.model,
        max_tokens: packet.maxTokens ?? 4096,
        ...(onText ? { stream: true } : {}),
        system,
        messages,
      },
    );
  }
  if (host === "gemini") {
    const key = needKey(host, options.apiKey);
    const model = geminiModelId(options.model);
    const generationConfig: Record<string, unknown> = {};
    if (packet.maxTokens) generationConfig.maxOutputTokens = packet.maxTokens;
    if (packet.json) generationConfig.responseMimeType = "application/json";
    return post(
      `${GEMINI}/${encodeURIComponent(model)}:${onText ? "streamGenerateContent?alt=sse" : "generateContent"}`,
      { "x-goog-api-key": key },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [{ text: message.content }],
        })),
        ...(Object.keys(generationConfig).length ? { generationConfig } : {}),
      },
    );
  }
  throw new Error("Choose a model first.");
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
  const raw = (await response.json().catch(() => null)) as { error?: unknown } | null;
  // Ollama and LM Studio may give the error as plain text.
  const body = (typeof raw?.error === "string" ? { error: { message: raw.error } } : raw) as {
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
  if (
    /context (length|window|size)|maximum context|prompt is too long|n_ctx|too many tokens/i.test(
      body?.error?.message ?? "",
    )
  )
    throw new Error(
      "This is more text than the model can read at once. Choose a smaller scope or start a new chat.",
    );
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
