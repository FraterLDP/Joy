import { useEffect, useId, useRef, useState } from "react";
import { currentKey, prepareAsk, rememberKey, sendPacket, type AiPacket } from "@joy/ai";
import { cutNote, sceneAllowed, selectById, type PacketSource } from "@/data/aiPolicy";
import { defaultProjectAi } from "@/data/types";
import { countWords } from "@/data/words";
import { recordHere } from "@/state/aiRecord";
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
  const trigger = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<AiPacket | null>(null);
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");

  async function run(confirmed: boolean) {
    const opened = useProject.getState().opened;
    const ai = opened?.manifest.ai ?? defaultProjectAi();
    const nodes = new Map(opened?.nodes.map((node) => [node.id, node]));
    const world = useWorld.getState();
    const privateIds = new Set(
      world.bundle.entries.filter((entry) => entry.secret).map((entry) => entry.id),
    );
    const wanted = source.scenes.filter((scene) => sceneAllowed(nodes, scene.id, ai.context));
    const openScenes = wanted.filter((scene) => {
      const node = nodes.get(scene.id);
      const chapterId = node?.kind === "chapter" ? node.id : node?.parentId;
      return !chapterId || !(ai.sealedChapters ?? []).includes(chapterId);
    });
    if (wanted.length > 0 && openScenes.length === 0) {
      setNote("That chapter is set to Never use AI. Nothing is sent.");
      setPreview(null);
      return;
    }
    const prepared = prepareAsk({
      purpose,
      question,
      entries:
        world.path === opened?.path
          ? selectById(source.entries, ai.context.entryIds).filter(
              (entry) => !privateIds.has(entry.id),
            )
          : [],
      scenes: openScenes.map((scene) => {
        const node = nodes.get(scene.id);
        const chapterId = node?.kind === "chapter" ? node.id : (node?.parentId ?? undefined);
        return { ...scene, chapterId };
      }),
      sanctuary: ai.sanctuary,
      privacy: ai.privacy,
      preview: ai.preview,
      confirmed,
      sealedChapterIds: ai.sealedChapters ?? [],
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
      const reply = await sendPacket(prepared.packet, {
        host: ai.host,
        model: ai.model,
        apiKey,
      });
      setAnswer(reply.text);
      if (reply.cut) setNote(cutNote(reply.cut));
      onAnswer?.(reply.text, prepared.packet.citations);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The model did not reply.");
    }
  }

  return (
    <div className="ask-box">
      <button ref={trigger} className="ghost" type="button" onClick={() => void run(false)}>
        {label}
      </button>
      {note ? <p className="quiet">{note}</p> : null}
      {answer ? (
        <div className="note-card">
          <p>{answer}</p>
          <button
            className="texty"
            type="button"
            onClick={() =>
              void navigator.clipboard
                .writeText(answer)
                .then(() =>
                  recordHere({ kind: "copied", task: purpose, words: countWords(answer) }),
                )
            }
          >
            Copy
          </button>
        </div>
      ) : null}
      {preview ? (
        <AskPreview
          packet={preview}
          onSend={() => void run(true)}
          onCancel={() => {
            setPreview(null);
            requestAnimationFrame(() => trigger.current?.focus());
          }}
        />
      ) : null}
    </div>
  );
}

function AskPreview({
  packet,
  onSend,
  onCancel,
}: {
  packet: AiPacket;
  onSend: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    cancel.current?.focus();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="ask-preview"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <header>
        <p className="kind">This will be sent</p>
        <h2 id={titleId}>{packet.purpose}</h2>
      </header>
      <div className="ask-preview-body">
        <p>{packet.prompt}</p>
        {packet.citations.length > 0 ? (
          <details>
            <summary>Sources ({packet.citations.length})</summary>
            <ul className="recent">
              {packet.citations.map((item) => (
                <li key={item.id}>{item.title}</li>
              ))}
            </ul>
          </details>
        ) : null}
        <pre className="snapshot-card">{packet.sentText || "No project text is attached."}</pre>
      </div>
      <footer className="actions">
        <button ref={cancel} className="ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" type="button" onClick={onSend}>
          Send
        </button>
      </footer>
    </dialog>
  );
}
