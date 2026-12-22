import { useState } from "react";
import {
  packetTouchesSeal,
  prepareAsk as prepare,
  savedAi,
  type AiHost,
  type AiPacket,
  type AiReply,
  type AskInput,
  type PrivacyLevel,
  type SavedAi,
  type SendOptions,
} from "@/data/aiPolicy";
import { isTauri } from "@/persistence/api";
import { countWords } from "@/data/words";
import { recordHere } from "@/state/aiRecord";
import { useProject } from "@/state/project";
import { ChatGptSettings } from "./ChatGptSettings";
import { ClaudeDesktopSettings } from "./ClaudeDesktop";
import { useFollowProject } from "./followProject";
import { AiAccess } from "./AiAccess";
import { ModelSetup, withPrivacy } from "./ModelSetup";
import { modelLabel } from "./chatTargets";
import { modelFetch } from "./modelFetch";
import { checkModel, completeChat, listModels } from "./providers";

export { ChatDesk, WritingChat, WritingChatButton, AskSelection } from "./Chat";

export type { AiHost, AiPacket, PrivacyLevel };

const held = new Map<string, string>();

export function aiAvailable(): boolean {
  return true;
}

export function prepareAsk(input: Omit<AskInput, "edition">) {
  return prepare({ ...input, edition: "pioneer" });
}

export async function sendPacket(packet: AiPacket, options: SendOptions): Promise<AiReply> {
  const opened = useProject.getState().opened;
  const ai = opened?.manifest.ai;
  if (!ai || ai.sanctuary || ai.privacy === "off")
    throw new Error("AI is unavailable for this project.");
  if (packetTouchesSeal(opened?.nodes ?? [], packet.citations, ai.sealedChapters))
    throw new Error("A chapter in this request is set to Never use AI. Nothing was sent.");
  if (ai.host !== options.host || ai.model !== options.model)
    throw new Error("AI settings changed. Review the message again.");
  checkModel(ai);
  recordHere({
    kind: "asked",
    task: packet.purpose,
    model: modelLabel(options.host, options.model),
    words: countWords(packet.sentText) + countWords(packet.prompt),
  });
  return completeChat(packet, options, modelFetch);
}

export async function holdKey(host: string, secret: string) {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("keychain_set", { account: host, secret });
    const stored = await invoke<string | null>("keychain_get", { account: host });
    if (stored !== secret) throw new Error("Joy could not verify the saved API key.");
  }
  held.set(host, secret);
}

export function currentKey(host: string): string | null {
  return held.get(host) ?? null;
}

export async function rememberKey(host: string): Promise<string | null> {
  if (!isTauri()) return currentKey(host);
  const { invoke } = await import("@tauri-apps/api/core");
  const stored = await invoke<string | null>("keychain_get", { account: host });
  if (stored) held.set(host, stored);
  return stored;
}

async function hostKey(host: AiHost): Promise<string | null> {
  if (host === "ollama" || host === "lmstudio") return null;
  return currentKey(host) ?? (await rememberKey(host));
}

/** Asks the host which models it has. Only the key is sent. */
export async function detectModels(host: AiHost): Promise<string[]> {
  return listModels(host, await hostKey(host), modelFetch);
}

/** Sends one line with none of the project in it, to show that the model answers. */
export async function testModel(ai: SavedAi): Promise<void> {
  checkModel(ai);
  await completeChat(
    {
      purpose: "Connection test",
      prompt: "Reply with the word ready.",
      system: "This is a connection test.",
      sentText: "",
      citations: [],
    },
    { host: ai.host, model: ai.model, apiKey: await hostKey(ai.host) },
    modelFetch,
  );
}

export function AiSettings() {
  return <PioneerSettings />;
}

/** Work that runs while Joy is open, outside any screen. */
export function AiBackground() {
  useFollowProject();
  return null;
}

function ProviderKeyField({ host }: { host: string }) {
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");

  async function saveKey() {
    const secret = key.trim();
    if (!secret || status === "saving") return;
    setStatus("saving");
    try {
      await holdKey(host, secret);
      setKey("");
      setStatus("saved");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className="field">
      <label>
        <span>API key, stored in the system keychain</span>
        <input
          aria-label="API key"
          type="password"
          value={key}
          autoComplete="off"
          readOnly={status === "saving"}
          onChange={(event) => {
            setKey(event.target.value);
            setStatus("idle");
          }}
          onBlur={() => void saveKey()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>
      {status === "saving" ? <p role="status">Saving API key…</p> : null}
      {status === "saved" ? (
        <p role="status">
          {isTauri() ? "API key saved to the system keychain." : "API key saved for this session."}
        </p>
      ) : null}
      {status === "failed" ? (
        <p role="alert">
          Joy could not save your API key to the system keychain. Press Enter to retry.
        </p>
      ) : null}
    </div>
  );
}

function PioneerSettings() {
  const opened = useProject((state) => state.opened);
  const updateAi = useProject((state) => state.updateAi);
  const ai = opened?.manifest.ai ?? emptyAi();
  const [token, setToken] = useState("");
  const [link, setLink] = useState<ConnectorState>({ state: "idle", message: "" });
  const [copied, setCopied] = useState(false);
  if (!opened) return null;

  function start(project: string, write: boolean) {
    setLink({ state: "starting", message: "Starting the connector…" });
    setCopied(false);
    void startConnector(project, write)
      .then((started) => {
        setToken(started.token);
        setLink({ state: "running", message: started.note });
      })
      .catch((error: unknown) => {
        setToken("");
        setLink({
          state: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      });
  }

  function save(next: SavedAi) {
    void updateAi(savedAi(next));
  }

  const connector = connectorSteps(token || "the-token-shown-when-you-start");

  return (
    <section id="ai-settings" tabIndex={-1}>
      <h2>AI</h2>
      <p className="quiet">
        AI is optional, and off until you turn it on. A model on this computer keeps every word
        here. With your own account, the text you send goes to that company.
      </p>
      <label className="toggle">
        <span>
          <strong>Never use AI on this book</strong>
          <span className="quiet">Locks AI out, including connected apps.</span>
        </span>
        <button
          type="button"
          role="switch"
          aria-label="Never use AI on this book"
          aria-checked={ai.sanctuary}
          onClick={() => save({ ...ai, sanctuary: !ai.sanctuary, privacy: "off" })}
        >
          {ai.sanctuary ? "On" : "Off"}
        </button>
      </label>
      <label className="field">
        <span>Where AI runs</span>
        <select
          aria-label="Where AI runs"
          value={ai.privacy}
          disabled={ai.sanctuary}
          onChange={(event) => save(withPrivacy(ai, event.target.value as PrivacyLevel))}
        >
          <option value="off">Off</option>
          <option value="vault">On this computer</option>
          <option value="connected">My own AI account</option>
        </select>
      </label>
      {ai.privacy !== "off" && !ai.sanctuary ? (
        <ModelSetup ai={ai} save={save}>
          {ai.privacy === "connected" && ai.host ? (
            <ProviderKeyField key={ai.host} host={ai.host} />
          ) : null}
        </ModelSetup>
      ) : null}
      {ai.privacy !== "off" || (ai.sealedChapters ?? []).length ? (
        <AiAccess ai={ai} nodes={opened.nodes} save={save} />
      ) : null}
      <label className="toggle">
        <span>Show what will be sent</span>
        <button
          type="button"
          role="switch"
          aria-checked={ai.preview}
          onClick={() => save({ ...ai, preview: !ai.preview })}
        >
          {ai.preview ? "On" : "Off"}
        </button>
      </label>
      <label className="toggle">
        <span>Allow chat in focus</span>
        <input
          type="checkbox"
          checked={ai.allowChatInFocus ?? false}
          onChange={(event) => save({ ...ai, allowChatInFocus: event.target.checked })}
        />
      </label>
      <label className="toggle">
        <span>Don’t save chat history</span>
        <input
          type="checkbox"
          checked={ai.dontSaveChatHistory ?? false}
          onChange={(event) => save({ ...ai, dontSaveChatHistory: event.target.checked })}
        />
      </label>
      <p className="quiet">
        Anthropic privacy: https://www.anthropic.com/legal/privacy. OpenAI privacy:
        https://openai.com/privacy. Google Gemini privacy: https://ai.google.dev/gemini-api/terms.
        Those pages are theirs. Joy does not open them for you.
      </p>
      <ChatGptSettings connected={ai.privacy === "connected" && !ai.sanctuary} />
      <ClaudeDesktopSettings sealed={ai.sanctuary} />
      <h2>Connector for other apps</h2>
      <p>
        Claude Desktop doesn&apos;t need this. Other apps, such as Codex, connect to a reader on
        this computer with a token. Suggestions follow the switch above, and each one waits for you
        under Suggestions.
      </p>
      <button
        className="ghost"
        type="button"
        disabled={link.state === "starting"}
        aria-busy={link.state === "starting"}
        onClick={() =>
          start(opened.path, localStorage.getItem("joy-mcp-write") === "1" && !ai.sanctuary)
        }
      >
        {link.state === "starting"
          ? "Starting…"
          : link.state === "running"
            ? "Restart connector"
            : "Start connector"}
      </button>
      {link.state !== "idle" ? (
        <div
          className="connector-status"
          data-state={link.state}
          role={link.state === "failed" ? "alert" : "status"}
        >
          <p>
            <strong>
              {link.state === "starting"
                ? "Starting"
                : link.state === "running"
                  ? "Connector running"
                  : "The connector did not start"}
            </strong>
            {link.message ? ` ${link.message}` : null}
          </p>
          {link.state === "running" ? (
            <>
              <p className="connector-token">
                <span>New token</span>
                <code>{token}</code>
                <button
                  className="ghost"
                  type="button"
                  onClick={() =>
                    void navigator.clipboard.writeText(token).then(() => setCopied(true))
                  }
                >
                  {copied ? "Copied" : "Copy token"}
                </button>
              </p>
              <p className="quiet">
                Each start makes a new token. Update it in every app that connects, or restart only
                when you need to.
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      <pre className="snapshot-card">{connector}</pre>
    </section>
  );
}

interface ConnectorState {
  state: "idle" | "starting" | "running" | "failed";
  message: string;
}

function emptyAi(): SavedAi {
  return {
    sanctuary: false,
    privacy: "off",
    preview: true,
    host: "",
    model: "",
    context: { bookIds: null, chapterIds: null, entryIds: null },
  };
}

function connectorSteps(token: string): string {
  return `Codex, ~/.codex/config.toml:
[mcp_servers.joy]
url = "http://127.0.0.1:47321/mcp"

[mcp_servers.joy.http_headers]
Authorization = "Bearer ${token}"`;
}

async function startConnector(
  project: string,
  write: boolean,
): Promise<{ token: string; note: string }> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke("start_mcp", { project, write });
  }
  throw new Error(
    "The browser preview cannot start it. The desktop app does, or from the project folder: node pioneer/mcp/server.mjs",
  );
}
