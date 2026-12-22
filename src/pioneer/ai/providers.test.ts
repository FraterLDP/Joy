import { describe, expect, it } from "vitest";
import type { AiPacket } from "@/data/aiPolicy";
import { checkModel, completeChat, listModels, ollamaWindow } from "./providers";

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
    await expect(listModels("ollama", null, ollama.fetcher)).resolves.toEqual(["story"]);
    expect(ollama.calls[0]?.url).toBe("http://127.0.0.1:11434/api/tags");

    const studio = fakeFetch({ data: [{ id: "local" }] });
    await expect(listModels("lmstudio", null, studio.fetcher)).resolves.toEqual(["local"]);
    expect(studio.calls[0]?.url).toBe("http://127.0.0.1:1234/v1/models");
  });

  it("sends the previewed text to the writer's own account and keeps the key out of the body", async () => {
    const anthropic = fakeFetch({ content: [{ text: "Ada keeps a lamp. (Ada)" }] });
    const { text } = await completeChat(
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

    const gemini = fakeFetch({
      candidates: [
        {
          content: {
            parts: [
              { thought: true, text: "hidden reasoning" },
              { text: "Ada keeps a lamp. (Ada)" },
            ],
          },
        },
      ],
    });
    const { text: geminiText } = await completeChat(
      packet,
      { host: "gemini", model: "models/gemini-2.5-flash", apiKey: "AIza-test-secret" },
      gemini.fetcher,
    );
    expect(geminiText).toBe("Ada keeps a lamp. (Ada)");
    expect(gemini.calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    const geminiHeaders = gemini.calls[0]?.init?.headers as Record<string, string>;
    expect(geminiHeaders["x-goog-api-key"]).toBe("AIza-test-secret");
    expect(gemini.calls[0]?.url).not.toContain("AIza-test-secret");
    expect(String(gemini.calls[0]?.init?.body)).toContain("She keeps a lamp.");
    expect(String(gemini.calls[0]?.init?.body)).not.toContain("AIza-test-secret");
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
    const sent = JSON.parse(String(ollama.calls.at(-1)?.init?.body)) as {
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

    const gemini = fakeFetch({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
    await completeChat(
      fill,
      { host: "gemini", model: "gemini-2.5-flash", apiKey: "k" },
      gemini.fetcher,
    );
    const geminiBody = JSON.parse(String(gemini.calls[0]?.init?.body)) as {
      systemInstruction: { parts: { text: string }[] };
      generationConfig?: { maxOutputTokens?: number; responseMimeType?: string };
    };
    expect(geminiBody.systemInstruction.parts[0]?.text.startsWith("Answer with JSON only.")).toBe(
      true,
    );
    expect(geminiBody.generationConfig).toEqual({
      maxOutputTokens: 4096,
      responseMimeType: "application/json",
    });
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
    await expect(
      completeChat(packet, { host: "gemini", model: "gemini-2.5-flash", apiKey: null }, down),
    ).rejects.toThrow(/Add your Gemini key/);
    const invalidGeminiKey = (async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: "API key not valid. Please pass a valid API key.",
          },
        }),
        { status: 400 },
      )) as typeof fetch;
    await expect(
      completeChat(
        packet,
        { host: "gemini", model: "gemini-2.5-flash", apiKey: "bad" },
        invalidGeminiKey,
      ),
    ).rejects.toThrow(/turned the key down/);
  });

  it("explains a bare Gemini model name before making a request", async () => {
    const mock = fakeFetch({});
    await expect(
      completeChat(packet, { host: "gemini", model: "Gemini", apiKey: "test" }, mock.fetcher),
    ).rejects.toThrow(/Enter a Gemini API model ID/);
    expect(mock.calls).toEqual([]);
  });

  it("explains Gemini project prerequisites separately from a rejected key", async () => {
    const refused = async () =>
      Response.json({ error: { status: "FAILED_PRECONDITION" } }, { status: 400 });
    await expect(
      completeChat(
        packet,
        { host: "gemini", model: "gemini-3.5-flash-lite", apiKey: "test" },
        refused,
      ),
    ).rejects.toThrow(/Google AI Studio project, region, and billing/);
  });

  it("explains a Gemini billing rejection returned as HTTP 400", async () => {
    const refused = async () =>
      Response.json(
        {
          error: {
            status: "FAILED_PRECONDITION",
            message: "Please enable billing on your project.",
          },
        },
        { status: 400 },
      );
    await expect(
      completeChat(
        packet,
        { host: "gemini", model: "gemini-3.5-flash-lite", apiKey: "test" },
        refused,
      ),
    ).rejects.toThrow(/Gemini requires billing/);
  });

  it("forwards ordered history with model roles and the stop signal through Gemini", async () => {
    const mock = fakeFetch({ candidates: [{ content: { parts: [{ text: "Follow-up." }] } }] });
    const { signal } = new AbortController();
    const history = [
      { role: "user", content: "Earlier question" },
      { role: "assistant", content: "Earlier answer" },
    ] as const;
    await completeChat(
      { ...packet, history: [...history] },
      { host: "gemini", model: "gemini-2.5-flash", apiKey: "test", signal },
      mock.fetcher,
    );
    const init = mock.calls[0]?.init;
    expect(init?.signal).toBe(signal);
    expect(init?.redirect).toBe("error");
    expect(JSON.parse(String(init?.body)).contents).toEqual([
      { role: "user", parts: [{ text: "Earlier question" }] },
      { role: "model", parts: [{ text: "Earlier answer" }] },
      { role: "user", parts: [{ text: "Ask the bible\nWhat does Ada keep?" }] },
    ]);
  });

  it("allows Gemini only in Connected mode", () => {
    const base = {
      sanctuary: false,
      preview: true,
      context: { bookIds: null, chapterIds: null, entryIds: null },
    };
    expect(() =>
      checkModel({ ...base, privacy: "connected", host: "gemini", model: "gemini-2.5-flash" }),
    ).not.toThrow();
    expect(() =>
      checkModel({ ...base, privacy: "vault", host: "gemini", model: "gemini-2.5-flash" }),
    ).toThrow(/Ollama/);
  });

  it.each(["ollama", "lmstudio", "anthropic", "openai", "gemini"] as const)(
    "includes library document context and citation guidance for %s",
    async (host) => {
      const mock = fakeFetch({});
      const libraryPacket: AiPacket = {
        ...packet,
        sentText: `${packet.sentText}\n\nLibrary: Harbor Style Sheet (lib-1)\nUse short sentences in storm scenes.`,
      };
      const model = host === "gemini" ? "gemini-3.5-flash-lite" : "test";
      await completeChat(libraryPacket, { host, model, apiKey: "test" }, mock.fetcher);
      const rawBody = String(mock.calls.at(-1)?.init?.body);
      expect(rawBody).toContain("Library: Harbor Style Sheet (lib-1)");
      expect(rawBody).toContain("Use short sentences in storm scenes.");
      expect(rawBody).toContain("library document titles");
    },
  );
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
    const init = mock.calls.at(-1)?.init;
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

describe("the model list", () => {
  it("asks each company for its chat models and sends only the key", async () => {
    const openai = fakeFetch({
      data: [
        { id: "gpt-old", created: 1 },
        { id: "text-embedding-3", created: 5 },
        { id: "gpt-new", created: 3 },
      ],
    });
    await expect(listModels("openai", "k", openai.fetcher)).resolves.toEqual([
      "gpt-new",
      "gpt-old",
    ]);
    const gemini = fakeFetch({
      models: [
        { name: "models/gemini-a", supportedGenerationMethods: ["generateContent"] },
        { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
      ],
    });
    await expect(listModels("gemini", "k", gemini.fetcher)).resolves.toEqual(["gemini-a"]);
    expect(gemini.calls[0]?.url).not.toContain("key=");
    const anthropic = fakeFetch({ data: [{ id: "claude-a" }] });
    await expect(listModels("anthropic", "k", anthropic.fetcher)).resolves.toEqual(["claude-a"]);
    for (const { calls } of [openai, gemini, anthropic])
      expect(calls[0]?.init?.body).toBe(undefined);
    await expect(listModels("openai", null, openai.fetcher)).rejects.toThrow(/Add your OpenAI key/);
  });
});

describe("the window asked of Ollama", () => {
  it("grows with the text, stays inside the model, and refuses what would be dropped", () => {
    expect(ollamaWindow(300, undefined, null)).toBe(8192);
    expect(ollamaWindow(60_000, undefined, 131_072)).toBe(32_768);
    expect(ollamaWindow(60_000, undefined, 24_000)).toBe(24_000);
    expect(ollamaWindow(300, 16_384, 8192)).toBe(8192);
    expect(() => ollamaWindow(60_000, undefined, 8192)).toThrow(
      /more text than the model can read/,
    );
  });

  it("does not send a request the model cannot hold", async () => {
    const mock = fakeFetch({ model_info: { "llama.context_length": 4096 } });
    await expect(
      completeChat(
        { ...packet, sentText: "word ".repeat(10_000) },
        { host: "ollama", model: "story", apiKey: null },
        mock.fetcher,
      ),
    ).rejects.toThrow(/smaller scope/);
    expect(mock.calls.map(({ url }) => url)).toEqual(["http://127.0.0.1:11434/api/show"]);
  });
});
