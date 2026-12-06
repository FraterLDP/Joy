import { useState } from "react";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import type { PacketSource } from "@/data/aiPolicy";
import type { ProjectAi } from "@/data/types";

export function AskBox({
  label,
  purpose,
  question,
  source,
  ai,
  onAnswer,
}: {
  label: string;
  purpose: string;
  question: string;
  source: Pick<PacketSource, "entries" | "scenes">;
  ai: ProjectAi;
  onAnswer?: (text: string, citations: AiPacket["citations"]) => void;
}) {
  const [preview, setPreview] = useState<AiPacket | null>(null);
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");

  async function run(confirmed: boolean) {
    const prepared = prepareAsk({
      purpose,
      question,
      entries: source.entries,
      scenes: source.scenes,
      sanctuary: ai.sanctuary,
      privacy: ai.privacy,
      preview: ai.preview,
      confirmed,
    });
    if (prepared.gate.action === "block") {
      setNote(prepared.gate.reason);
      setPreview(null);
      return;
    }
    if (prepared.gate.action === "preview") {
      setPreview(prepared.packet);
      return;
    }
    let text = "";
    try {
      text = await sendPacket(prepared.packet, {
        host: ai.host,
        model: ai.model,
        apiKey: currentKey(ai.host) ?? (await rememberKey(ai.host)),
      });
    } catch (error) {
      setPreview(null);
      setNote(error instanceof Error ? error.message : String(error));
      return;
    }
    setPreview(null);
    setNote("");
    setAnswer(text);
    onAnswer?.(text, prepared.packet.citations);
  }

  return (
    <div className="ask-box">
      <button className="ghost" type="button" onClick={() => void run(false)}>
        {label}
      </button>
      {note ? <p className="quiet">{note}</p> : null}
      {answer ? (
        <div className="note-card">
          <p>{answer}</p>
          <button
            className="texty"
            type="button"
            onClick={() => void navigator.clipboard.writeText(answer)}
          >
            Copy
          </button>
        </div>
      ) : null}
      {preview ? (
        <div
          className="opening"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ask-preview-title"
        >
          <div className="welcome-card">
            <p className="kind">This will be sent</p>
            <h2 id="ask-preview-title">{preview.purpose}</h2>
            <p>{preview.prompt}</p>
            <pre className="snapshot-card">
              {preview.sentText || "No project text is attached."}
            </pre>
            <p className="quiet">
              {preview.citations.length
                ? `Cites ${preview.citations.map((item) => item.title).join(", ")}.`
                : "Nothing from the project is attached."}
            </p>
            <div className="actions">
              <button className="primary" type="button" onClick={() => void run(true)}>
                Send
              </button>
              <button className="ghost" type="button" onClick={() => setPreview(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
