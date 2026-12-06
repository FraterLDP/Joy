import { useState } from "react";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import { sceneAllowed, selectById, type PacketSource } from "@/data/aiPolicy";
import { defaultProjectAi } from "@/data/types";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

export function AskBox({
  label,
  purpose,
  question,
  source,
  onAnswer,
}: {
  label: string;
  purpose: string;
  question: string;
  source: Pick<PacketSource, "entries" | "scenes">;
  onAnswer?: (text: string, citations: AiPacket["citations"]) => void;
}) {
  const [preview, setPreview] = useState<AiPacket | null>(null);
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");

  async function run(confirmed: boolean) {
    const opened = useProject.getState().opened;
    const ai = opened?.manifest.ai ?? defaultProjectAi();
    const nodes = new Map(opened?.nodes.map((node) => [node.id, node]));
    const prepared = prepareAsk({
      purpose,
      question,
      entries:
        useWorld.getState().path === opened?.path
          ? selectById(source.entries, ai.context.entryIds)
          : [],
      scenes: source.scenes.filter((scene) => sceneAllowed(nodes, scene.id, ai.context)),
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
    if (
      prepared.gate.action === "preview" ||
      (confirmed && JSON.stringify(preview) !== JSON.stringify(prepared.packet))
    ) {
      setPreview(prepared.packet);
      return;
    }
    setPreview(null);
    setNote("");
    try {
      const apiKey =
        ai.privacy === "connected" ? (currentKey(ai.host) ?? (await rememberKey(ai.host))) : null;
      const current = useProject.getState().opened;
      if (current?.path !== opened?.path || current?.manifest !== opened?.manifest) {
        throw new Error("AI settings changed. Review the message again.");
      }
      const text = await sendPacket(prepared.packet, {
        host: ai.host,
        model: ai.model,
        apiKey,
      });
      setAnswer(text);
      onAnswer?.(text, prepared.packet.citations);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The model did not reply.");
    }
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
