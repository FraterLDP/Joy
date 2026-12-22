import type { AiHost, AiReply, ReplyCut } from "@/data/aiPolicy";

/** What one message from a provider adds to the reply. */
interface Piece {
  text: string;
  /** The provider's own word for why the reply ended, once it has. */
  end?: string;
  error?: string;
}

/** The provider answered, but with no text. Another request may still work. */
export class NoReplyError extends Error {}

type Json = Record<string, unknown>;

const LENGTH = new Set(["length", "max_tokens", "model_context_window_exceeded"]);
const DECLINED = new Set([
  "refusal",
  "content_filter",
  "safety",
  "recitation",
  "blocklist",
  "prohibited_content",
  "spii",
]);

/** Reads a whole reply and a streamed part alike, since each provider uses the same names in both. */
export function readPiece(host: AiHost, body: Json): Piece {
  const failure = body.error as { message?: string } | string | undefined;
  if (failure) {
    return { text: "", error: typeof failure === "string" ? failure : (failure.message ?? "") };
  }
  if (host === "ollama") {
    const message = body.message as { content?: string } | undefined;
    return { text: message?.content ?? "", end: body.done ? word(body.done_reason) : undefined };
  }
  if (host === "anthropic") {
    const delta = body.delta as { text?: string; stop_reason?: string } | undefined;
    const content = body.content as { text?: string }[] | undefined;
    return {
      text: delta?.text ?? content?.map((part) => part.text ?? "").join("") ?? "",
      end: found(delta?.stop_reason ?? body.stop_reason),
    };
  }
  if (host === "gemini") {
    const candidate = (
      body.candidates as
        | {
            finishReason?: string;
            content?: { parts?: { text?: string; thought?: boolean }[] };
          }[]
        | undefined
    )?.[0];
    const blocked = (body.promptFeedback as { blockReason?: string } | undefined)?.blockReason;
    return {
      text:
        candidate?.content?.parts
          ?.filter((part) => !part.thought)
          .map((part) => part.text ?? "")
          .join("") ?? "",
      end: blocked ? "safety" : found(candidate?.finishReason),
    };
  }
  const choice = (
    body.choices as
      | {
          finish_reason?: string | null;
          message?: { content?: string | null; refusal?: string | null };
          delta?: { content?: string | null; refusal?: string | null };
        }[]
      | undefined
  )?.[0];
  const part = choice?.delta ?? choice?.message;
  return { text: part?.content ?? part?.refusal ?? "", end: found(choice?.finish_reason) };
}

function found(value: unknown): string | undefined {
  return value ? word(value) : undefined;
}

function word(value: unknown): string {
  return typeof value === "string" ? value.toLowerCase() : "stop";
}

function finish(text: string, end: string | undefined): AiReply {
  let cut: ReplyCut | undefined;
  if (end && LENGTH.has(end)) cut = "length";
  else if (end && DECLINED.has(end)) cut = "declined";
  if (text.trim()) return cut ? { text, cut } : { text };
  if (cut === "declined")
    throw new NoReplyError(
      "The provider declined to answer this. Reword the question or try another.",
    );
  if (cut === "length")
    throw new NoReplyError(
      "The model ran out of room before it wrote anything. Try a smaller scope or another model.",
    );
  return { text };
}

/** Reads a reply that arrives in one piece. */
export async function readWhole(host: AiHost, response: Response): Promise<AiReply> {
  const piece = readPiece(host, (await response.json()) as Json);
  if (piece.error !== undefined) throw new Error(stoppedBy(piece.error));
  return finish(piece.text, piece.end);
}

/** Reads a reply as it is written, and passes on the text so far. A lost connection keeps that text. */
export async function readStream(
  host: AiHost,
  response: Response,
  onText: (text: string) => void,
  signal?: AbortSignal,
): Promise<AiReply> {
  // A server that does not stream answers with one JSON object.
  if (!response.body || /application\/json/i.test(response.headers.get("content-type") ?? "")) {
    const reply = await readWhole(host, response);
    onText(reply.text);
    return reply;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let waiting = "";
  let text = "";
  let end: string | undefined;

  const take = (line: string) => {
    const data = host === "ollama" ? line.trim() : /^data:(.*)$/.exec(line.trim())?.[1]?.trim();
    if (!data || data === "[DONE]") return;
    const piece = readPiece(host, JSON.parse(data) as Json);
    if (piece.error !== undefined) throw new Error(stoppedBy(piece.error));
    end = piece.end ?? end;
    if (!piece.text) return;
    text += piece.text;
    onText(text);
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      waiting += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = waiting.split("\n");
      waiting = done ? "" : (lines.pop() ?? "");
      lines.forEach(take);
      if (done) break;
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    if (signal?.aborted || !text.trim()) throw error;
    return { text, cut: "dropped" };
  }
  if (end === undefined) {
    if (text.trim()) return { text, cut: "dropped" };
    throw new Error("The connection closed before the model replied. Retry in a moment.");
  }
  return finish(text, end);
}

function stoppedBy(message: string): string {
  return `The model stopped with an error${message ? `: ${message}` : "."}`;
}
