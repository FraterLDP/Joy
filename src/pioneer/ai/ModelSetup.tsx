import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AiHost, PrivacyLevel, SavedAi } from "@/data/aiPolicy";
import { errorMessage } from "@/lib/message";
import { detectModels, testModel } from "./index";

const HOSTS: Record<Exclude<PrivacyLevel, "off">, [AiHost, string][]> = {
  vault: [
    ["ollama", "Ollama (127.0.0.1:11434)"],
    ["lmstudio", "LM Studio (127.0.0.1:1234)"],
  ],
  connected: [
    ["anthropic", "Anthropic"],
    ["openai", "OpenAI"],
    ["gemini", "Google Gemini"],
  ],
};

/** A model on this computer is no use in Connected, nor a company's in Vault, so the choice is cleared. */
export function withPrivacy(ai: SavedAi, privacy: PrivacyLevel): SavedAi {
  const fits = privacy === "off" || HOSTS[privacy].some(([host]) => host === ai.host);
  return fits ? { ...ai, privacy } : { ...ai, privacy, host: "", model: "" };
}

export function ModelSetup({
  ai,
  save,
  children,
}: {
  ai: SavedAi;
  save: (next: SavedAi) => void;
  /** The key field, shown between the host and its models. */
  children?: ReactNode;
}) {
  if (ai.privacy === "off") return null;
  return (
    <>
      <label className="field">
        <span>Model host</span>
        <select
          aria-label="Model host"
          value={ai.host}
          onChange={(event) => save({ ...ai, host: event.target.value as AiHost, model: "" })}
        >
          <option value="">None</option>
          {HOSTS[ai.privacy].map(([host, label]) => (
            <option key={host} value={host}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {children}
      {ai.host ? <ModelChoice key={`models-${ai.host}`} ai={ai} save={save} /> : null}
    </>
  );
}

type Work = "idle" | "looking" | "testing";

function ModelChoice({ ai, save }: { ai: SavedAi; save: (next: SavedAi) => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [work, setWork] = useState<Work>("idle");
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run(kind: Exclude<Work, "idle">, task: () => Promise<string>) {
    setWork(kind);
    setNote(null);
    let next: { text: string; failed: boolean };
    try {
      next = { text: await task(), failed: false };
    } catch (error) {
      next = { text: errorMessage(error), failed: true };
    }
    if (!mounted.current) return;
    setNote(next);
    setWork("idle");
  }

  const look = () =>
    run("looking", async () => {
      const found = await detectModels(ai.host);
      if (mounted.current) setModels(found);
      if (found.length) return `${found.length} ${found.length === 1 ? "model" : "models"} found.`;
      return ai.privacy === "vault"
        ? "The server is running, but it has no models yet. Download one there first."
        : "This key has no chat models.";
    });

  const test = () =>
    run("testing", async () => {
      const started = performance.now();
      await testModel(ai);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      return `${ai.model} answered in ${seconds} seconds.`;
    });

  return (
    <>
      {models.length > 0 ? (
        <label className="field">
          <span>Model</span>
          <select
            aria-label="Model"
            value={ai.model}
            onChange={(event) => save({ ...ai, model: event.target.value })}
          >
            <option value="">Choose</option>
            {ai.model && !models.includes(ai.model) ? (
              <option value={ai.model}>{ai.model} (not in the list)</option>
            ) : null}
            {models.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label className="field">
          <span>Model name</span>
          <input
            aria-label="Model name"
            value={ai.model}
            onChange={(event) => save({ ...ai, model: event.target.value })}
          />
        </label>
      )}
      <div className="actions model-actions">
        <button
          className="ghost"
          type="button"
          disabled={work !== "idle"}
          onClick={() => void look()}
        >
          {work === "looking" ? "Looking…" : "Look for models"}
        </button>
        {models.length > 0 ? (
          <button className="ghost" type="button" onClick={() => setModels([])}>
            Type a name instead
          </button>
        ) : null}
        <button
          className="ghost"
          type="button"
          disabled={work !== "idle" || !ai.model.trim()}
          onClick={() => void test()}
        >
          {work === "testing" ? "Testing…" : "Test the model"}
        </button>
      </div>
      <p className="quiet">The test sends one line. None of your book is in it.</p>
      {note ? <p role={note.failed ? "alert" : "status"}>{note.text}</p> : null}
    </>
  );
}
