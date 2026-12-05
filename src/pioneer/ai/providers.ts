import type { AiHost, AiPacket } from "@/data/aiPolicy";

export interface ChatOptions {
  host: AiHost;
  model: string;
  apiKey: string | null;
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
  const user = `${packet.purpose}\n${packet.prompt}`;
  if (options.host === "ollama") {
    const response = await fetcher("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: options.model,
        stream: false,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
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
    );
  }
  if (options.host === "openai") {
    return openaiStyle(
      "https://api.openai.com/v1/chat/completions",
      options.apiKey,
      options.model,
      system,
      user,
      fetcher,
    );
  }
  if (options.host === "anthropic") {
    const response = await fetcher("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": options.apiKey ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: options.model,
        max_tokens: 800,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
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
): Promise<string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const response = await fetcher(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}
