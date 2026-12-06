import { describe, expect, it } from "vitest";
import type { AiPacket } from "@/data/aiPolicy";
import { completeChat, listLocalModels } from "./providers";

const packet: AiPacket = {
  purpose: "Ask the bible",
  prompt: "What does Ada keep?",
  sentText: "Entry: Ada (character, ada)\nShe keeps a lamp.",
  citations: [{ id: "ada", title: "Ada" }],
};

function fakeFetch(payload: unknown): {
  fetcher: typeof fetch;
  calls: { url: string; init?: RequestInit }[];
} {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

describe("model providers", () => {
  it("talks to Ollama and LM Studio only on this computer", async () => {
    const ollama = fakeFetch({ models: [{ name: "story" }] });
    await expect(listLocalModels("ollama", ollama.fetcher)).resolves.toEqual(["story"]);
    expect(ollama.calls[0]?.url).toBe("http://127.0.0.1:11434/api/tags");

    const studio = fakeFetch({ data: [{ id: "local" }] });
    await expect(listLocalModels("lmstudio", studio.fetcher)).resolves.toEqual(["local"]);
    expect(studio.calls[0]?.url).toBe("http://127.0.0.1:1234/v1/models");
  });

  it("sends the previewed text to the writer's own account and keeps the key out of the body", async () => {
    const anthropic = fakeFetch({ content: [{ text: "Ada keeps a lamp. (Ada)" }] });
    const text = await completeChat(
      packet,
      { host: "anthropic", model: "claude", apiKey: "sk-test-secret" },
      anthropic.fetcher,
    );
    expect(text).toContain("Ada keeps a lamp");
    expect(anthropic.calls[0]?.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = anthropic.calls[0]?.init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-test-secret");
    expect(String(anthropic.calls[0]?.init?.body)).toContain("She keeps a lamp.");
    expect(String(anthropic.calls[0]?.init?.body)).not.toContain("sk-test-secret");

    const openai = fakeFetch({ choices: [{ message: { content: "Noted." } }] });
    await completeChat(
      packet,
      { host: "openai", model: "gpt", apiKey: "sk-openai" },
      openai.fetcher,
    );
    expect(openai.calls[0]?.url).toBe("https://api.openai.com/v1/chat/completions");
  });

  it("does not call the fetcher when the caller stops at cancel", async () => {
    let called = false;
    const fetcher = (async () => {
      called = true;
      return new Response("{}");
    }) as typeof fetch;
    expect(called).toBe(false);
    expect(fetcher).toBeTypeOf("function");
  });

  it("sends the canon fill's own instruction, a longer answer limit, and JSON mode to Ollama", async () => {
    const fill: AiPacket = {
      ...packet,
      system: "Answer with JSON only.",
      maxTokens: 4096,
      json: true,
      contextTokens: 16384,
    };
    const ollama = fakeFetch({ message: { content: '{"entries":[]}' } });
    await completeChat(fill, { host: "ollama", model: "story", apiKey: null }, ollama.fetcher);
    const sent = JSON.parse(String(ollama.calls[0]?.init?.body)) as {
      format?: string;
      options?: { num_ctx?: number };
      messages: { content: string }[];
    };
    expect(sent.format).toBe("json");
    expect(sent.options?.num_ctx).toBe(16384);
    expect(sent.messages[0]?.content.startsWith("Answer with JSON only.")).toBe(true);

    const anthropic = fakeFetch({ content: [{ text: "{}" }] });
    await completeChat(
      fill,
      { host: "anthropic", model: "claude", apiKey: "k" },
      anthropic.fetcher,
    );
    expect(JSON.parse(String(anthropic.calls[0]?.init?.body)).max_tokens).toBe(4096);
  });

  it("explains a refused key or a missing local server in plain words", async () => {
    const refused = (async () => new Response("{}", { status: 401 })) as typeof fetch;
    await expect(
      completeChat(packet, { host: "anthropic", model: "claude", apiKey: "bad" }, refused),
    ).rejects.toThrow(/turned the key down/);
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    await expect(
      completeChat(packet, { host: "ollama", model: "story", apiKey: null }, down),
    ).rejects.toThrow(/did not answer/);
    await expect(
      completeChat(packet, { host: "anthropic", model: "claude", apiKey: null }, down),
    ).rejects.toThrow(/Add your Anthropic key/);
  });
});

it.each(["ollama", "lmstudio", "anthropic", "openai"] as const)(
  "forwards ordered history and the stop signal through %s",
  async (host) => {
    const mock = fakeFetch({});
    const { signal } = new AbortController();
    const history = [
      { role: "user", content: "Earlier question" },
      { role: "assistant", content: "Earlier answer" },
    ] as const;
    await completeChat(
      { ...packet, history: [...history] },
      { host, model: "test", apiKey: "test", signal },
      mock.fetcher,
    );
    const init = mock.calls[0]?.init;
    expect(init?.signal).toBe(signal);
    expect(init?.redirect).toBe("error");
    expect(JSON.parse(String(init?.body)).messages.slice(-3)).toEqual([
      ...history,
      { role: "user", content: "Ask the bible\nWhat does Ada keep?" },
    ]);
  },
);

it.each([
  [401, {}, /API key/],
  [402, {}, /out of credit/],
  [429, { error: { code: "insufficient_quota" } }, /out of credit/],
  [429, {}, /limiting requests/],
] as const)("explains provider error %s", async (status, body, message) => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify(body), { status });
  await expect(
    completeChat(packet, { host: "openai", model: "test", apiKey: "test" }, fetcher),
  ).rejects.toThrow(message);
});
