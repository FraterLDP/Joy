import { Fragment, useState } from "react";
import {
  packetTouchesSeal,
  prepareAsk as prepare,
  savedAi,
  type AiHost,
  type AiPacket,
  type AskInput,
  type PrivacyLevel,
  type SavedAi,
  type SendOptions,
} from "@/data/aiPolicy";
import { isTauri } from "@/persistence/api";
import { useProject } from "@/state/project";
import { ChatGptSettings } from "./ChatGptSettings";
import { ClaudeDesktopSettings } from "./ClaudeDesktop";
import { useFollowProject } from "./followProject";
import { modelFetch } from "./modelFetch";
import { checkModel, completeChat, listLocalModels } from "./providers";

export { ChatDesk, WritingChat, WritingChatButton, AskSelection } from "./Chat";

export interface AiProvider {
  id: "none" | "local" | "apikey" | "mcp";
  label: string;
  connected: boolean;
  summary: string;
}

export type { AiHost, AiPacket, PrivacyLevel };

const held = new Map<string, string>();

export function moduleMarker(): string {
  return "JOY_PIONEER_AI_MODULE";
}

export function aiAvailable(): boolean {
  return true;
}

export function listProviders(): AiProvider[] {
  return [
    {
      id: "none",
      label: "Off",
      connected: false,
      summary: "Nothing is sent. The book stays on this computer.",
    },
    {
      id: "local",
      label: "Vault",
      connected: false,
      summary: "Ollama or LM Studio on this computer. Nothing leaves the machine.",
    },
    {
      id: "apikey",
      label: "Connected",
      connected: false,
      summary:
        "A ChatGPT plan for chat, or your own Anthropic, OpenAI, or Gemini key. Text goes to the selected provider.",
    },
    {
      id: "mcp",
      label: "Connector",
      connected: false,
      summary: "A local connector other apps on this computer can read. It does not call us.",
    },
  ];
}

export function prepareAsk(input: Omit<AskInput, "edition">) {
  return prepare({ ...input, edition: "pioneer" });
}

export async function sendPacket(packet: AiPacket, options: SendOptions): Promise<string> {
  const opened = useProject.getState().opened;
  const ai = opened?.manifest.ai;
  if (!ai || ai.sanctuary || ai.privacy === "off")
    throw new Error("AI is unavailable for this project.");
  if (packetTouchesSeal(opened?.nodes ?? [], packet.citations, ai.sealedChapters))
    throw new Error("Sanctuary seals a chapter in this request. Nothing was sent.");
  if (ai.host !== options.host || ai.model !== options.model)
    throw new Error("AI settings changed. Review the message again.");
  checkModel(ai);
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

export async function detectModels(host: "ollama" | "lmstudio"): Promise<string[]> {
  return listLocalModels(host, modelFetch);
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
      {status === "saving" ? <p role="status">Saving API key�</p> : null}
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
  const [models, setModels] = useState<string[]>([]);
  const [note, setNote] = useState("");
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
        Off sends nothing. Vault talks only to Ollama or LM Studio on this computer. Connected uses
        your own key, and the text goes to that company under your account. Sanctuary blocks all of
        it.
      </p>
      <label className="toggle">
        <span>Sanctuary</span>
        <button
          type="button"
          role="switch"
          aria-checked={ai.sanctuary}
          onClick={() => save({ ...ai, sanctuary: !ai.sanctuary, privacy: "off" })}
        >
          {ai.sanctuary ? "Sealed" : "Open"}
        </button>
      </label>
      <label className="field">
        <span>Privacy</span>
        <select
          aria-label="AI privacy"
          value={ai.privacy}
          disabled={ai.sanctuary}
          onChange={(event) => save({ ...ai, privacy: event.target.value as PrivacyLevel })}
        >
          <option value="off">Off</option>
          <option value="vault">Vault, on this computer</option>
          <option value="connected">Connected, your own key</option>
        </select>
      </label>
      <fieldset className="field">
        <legend>What the model can see</legend>
        <p className="quiet">
          Leave a group untouched and it can see all of them, including ones you add later.
        </p>
        {(["book", "chapter"] as const).map((kind) => (
          <div key={kind}>
            {opened.nodes
              .filter((node) => node.kind === kind)
              .map((node) => (
                <Fragment key={node.id}>
                  <label className="quiet">
                    <input
                      type="checkbox"
                      checked={
                        (kind === "book" ? ai.context.bookIds : ai.context.chapterIds) === null ||
                        (kind === "book" ? ai.context.bookIds : ai.context.chapterIds)?.includes(
                          node.id,
                        ) === true
                      }
                      onChange={(event) => {
                        const key = kind === "book" ? "bookIds" : "chapterIds";
                        const current =
                          ai.context[key] ??
                          opened.nodes.filter((item) => item.kind === kind).map((item) => item.id);
                        const next = event.target.checked
                          ? [...new Set([...current, node.id])]
                          : current.filter((id) => id !== node.id);
                        const all = opened.nodes
                          .filter((item) => item.kind === kind)
                          .map((item) => item.id);
                        save({
                          ...ai,
                          context: {
                            ...ai.context,
                            [key]: next.length === all.length ? null : next,
                          },
                        });
                      }}
                    />{" "}
                    {node.title}
                  </label>
                  {kind === "chapter" ? (
                    <label className="quiet">
                      <input
                        type="checkbox"
                        aria-label={`Sanctuary for ${node.title}`}
                        checked={(ai.sealedChapters ?? []).includes(node.id)}
                        onChange={(event) => {
                          const current = ai.sealedChapters ?? [];
                          const sealedChapters = event.target.checked
                            ? [...new Set([...current, node.id])]
                            : current.filter((id) => id !== node.id);
                          save({ ...ai, sealedChapters });
                        }}
                      />{" "}
                      Sanctuary
                    </label>
                  ) : null}
                </Fragment>
              ))}
          </div>
        ))}
      </fieldset>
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
        <input
          type="checkbox"
          checked={ai.allowChatInFocus ?? false}
          onChange={(event) => save({ ...ai, allowChatInFocus: event.target.checked })}
        />
        Allow chat in focus
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={ai.dontSaveChatHistory ?? false}
          onChange={(event) => save({ ...ai, dontSaveChatHistory: event.target.checked })}
        />
        Don’t save chat history
      </label>
      <label className="field">
        <span>Model host</span>
        <select
          aria-label="Model host"
          value={ai.host}
          onChange={(event) => save({ ...ai, host: event.target.value as AiHost })}
        >
          <option value="">None</option>
          <option value="ollama">Ollama (127.0.0.1:11434)</option>
          <option value="lmstudio">LM Studio (127.0.0.1:1234)</option>
          <option value="anthropic">Anthropic</option>
          <option value="openai">OpenAI</option>
          <option value="gemini">Google Gemini</option>
        </select>
      </label>
      {ai.host === "ollama" || ai.host === "lmstudio" ? (
        <button
          className="ghost"
          type="button"
          onClick={() =>
            void detectModels(ai.host as "ollama" | "lmstudio")
              .then(setModels)
              .catch(() => setNote("That local server is not running."))
          }
        >
          Look for models
        </button>
      ) : null}
      {models.length > 0 ? (
        <label className="field">
          <span>Model</span>
          <select
            aria-label="Model"
            value={ai.model}
            onChange={(event) => save({ ...ai, model: event.target.value })}
          >
            <option value="">Choose</option>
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
      {ai.host === "gemini" ? (
        <p className="quiet">
          Enter the API model ID from Google AI Studio, such as gemini-3.5-flash-lite.
        </p>
      ) : null}
      {ai.privacy === "connected" &&
      (ai.host === "anthropic" || ai.host === "openai" || ai.host === "gemini") ? (
        <ProviderKeyField key={ai.host} host={ai.host} />
      ) : null}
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
      {note ? <p>{note}</p> : null}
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
