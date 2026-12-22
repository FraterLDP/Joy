import { describe, expect, it } from "vitest";
import type { AiHost } from "@/data/aiPolicy";
import { readStream, readWhole } from "./replies";

const sse = (...events: unknown[]) =>
  events.map((event) => `event: x\r\ndata: ${JSON.stringify(event)}\r\n\r\n`).join("");
const lines = (...events: unknown[]) =>
  events.map((event) => `${JSON.stringify(event)}\n`).join("");

/** Sends the bytes a few at a time, so lines and accented letters are split between reads. */
function streamed(text: string, fail = false): Response {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at < bytes.length) controller.enqueue(bytes.slice(at, (at += 7)));
      else if (fail) controller.error(new TypeError("network"));
      else controller.close();
    },
  });
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

const openai = (content: string, end: string | null = null) => ({
  choices: [{ delta: { content }, finish_reason: end }],
});
const gemini = (text: string, finishReason?: string) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason }],
});

const cases: [AiHost, (end: "whole" | "length") => string][] = [
  [
    "ollama",
    (end) =>
      lines(
        { message: { content: "The café" }, done: false },
        { message: { content: " closed." }, done: false },
        { message: { content: "" }, done: true, done_reason: end === "whole" ? "stop" : "length" },
      ),
  ],
  [
    "openai",
    (end) =>
      sse(openai("The café"), openai(" closed."), openai("", end === "whole" ? "stop" : "length")) +
      "data: [DONE]\n\n",
  ],
  [
    "anthropic",
    (end) =>
      sse(
        { type: "message_start", message: { content: [], stop_reason: null } },
        { type: "content_block_delta", delta: { type: "text_delta", text: "The café" } },
        { type: "ping" },
        { type: "content_block_delta", delta: { type: "text_delta", text: " closed." } },
        {
          type: "message_delta",
          delta: { stop_reason: end === "whole" ? "end_turn" : "max_tokens" },
        },
        { type: "message_stop" },
      ),
  ],
  [
    "gemini",
    (end) => sse(gemini("The café"), gemini(" closed.", end === "whole" ? "STOP" : "MAX_TOKENS")),
  ],
];

describe.each(cases)("a streamed reply from %s", (host, body) => {
  it("is passed on as it is written", async () => {
    const seen: string[] = [];
    await expect(
      readStream(host, streamed(body("whole")), (text) => seen.push(text)),
    ).resolves.toEqual({ text: "The café closed." });
    expect(seen).toEqual(["The café", "The café closed."]);
  });

  it("says when the model ran out of room", async () => {
    await expect(readStream(host, streamed(body("length")), () => undefined)).resolves.toEqual({
      text: "The café closed.",
      cut: "length",
    });
  });
});

describe("a reply that goes wrong", () => {
  it("keeps the text when the connection is lost, with or without an error", async () => {
    const part = sse(openai("Half a thought"));
    for (const fail of [true, false])
      await expect(readStream("openai", streamed(part, fail), () => undefined)).resolves.toEqual({
        text: "Half a thought",
        cut: "dropped",
      });
  });

  it("fails plainly when nothing was written", async () => {
    await expect(readStream("openai", streamed(""), () => undefined)).rejects.toThrow(
      /closed before the model replied/,
    );
    await expect(
      readStream(
        "anthropic",
        streamed(sse({ type: "error", error: { message: "Overloaded" } })),
        () => undefined,
      ),
    ).rejects.toThrow(/Overloaded/);
  });

  it("marks a whole reply that was cut short, and explains a refusal", async () => {
    await expect(
      readWhole(
        "anthropic",
        Response.json({ content: [{ text: "A" }], stop_reason: "max_tokens" }),
      ),
    ).resolves.toEqual({ text: "A", cut: "length" });
    await expect(
      readWhole("gemini", Response.json({ promptFeedback: { blockReason: "SAFETY" } })),
    ).rejects.toThrow(/declined/);
    await expect(
      readWhole(
        "ollama",
        Response.json({ message: { content: "" }, done_reason: "length", done: true }),
      ),
    ).rejects.toThrow(/ran out of room/);
  });

  it("reads one whole object from a server that does not stream", async () => {
    const seen: string[] = [];
    await readStream("ollama", Response.json({ message: { content: "All at once" } }), (text) =>
      seen.push(text),
    );
    expect(seen).toEqual(["All at once"]);
  });
});
