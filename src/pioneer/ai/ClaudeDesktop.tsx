import { useEffect, useState } from "react";
import { isTauri } from "@/persistence/api";

interface DesktopStatus {
  installed: boolean;
  configPaths: string[];
  write: boolean;
}

const WRITE_KEY = "joy-mcp-write";

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

export function ClaudeDesktopSettings({ sealed }: { sealed: boolean }) {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [write, setWrite] = useState(() => localStorage.getItem(WRITE_KEY) === "1");
  const desktop = isTauri();

  useEffect(() => {
    if (!desktop) return;
    void call<DesktopStatus>("claude_desktop_status")
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [desktop]);

  async function install(nextWrite: boolean) {
    setBusy(true);
    setNote("");
    try {
      await call<string[]>("claude_desktop_install", { write: nextWrite });
      setStatus(await call<DesktopStatus>("claude_desktop_status"));
      setNote(
        "Done. Quit Claude Desktop completely (from the tray icon) and open it again. Joy then appears under its connectors.",
      );
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await call("claude_desktop_uninstall");
      setStatus(await call<DesktopStatus>("claude_desktop_status"));
      setNote("Removed. Restart Claude Desktop to finish.");
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  function toggleWrite() {
    const next = !write;
    setWrite(next);
    localStorage.setItem(WRITE_KEY, next ? "1" : "0");
    if (status?.installed) void install(next);
    else setNote("Saved. It takes effect when you add Joy to Claude Desktop.");
  }

  return (
    <section aria-labelledby="claude-desktop-heading">
      <h2 id="claude-desktop-heading">Claude Desktop</h2>
      <p>
        Talk about your book in Claude Desktop, on your own Claude plan. Claude reads the project
        open in Joy: the binder, scenes, canon, plot board and timelines. When it suggests a
        revision, a new scene or a note, the suggestion waits in Joy. Nothing in your manuscript
        changes until you accept it here.
      </p>
      {sealed ? (
        <p className="quiet">
          This book is set to Never use AI, so Claude Desktop can&apos;t read it.
        </p>
      ) : null}
      <label className="toggle">
        <span>Let Claude send suggestions</span>
        <button
          type="button"
          role="switch"
          aria-label="Let Claude send suggestions"
          aria-checked={write}
          disabled={busy}
          onClick={toggleWrite}
        >
          {write ? "On" : "Off"}
        </button>
      </label>
      {desktop ? (
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void install(write)}
          >
            {status?.installed ? "Update Claude Desktop" : "Add to Claude Desktop"}
          </button>
          {status?.installed ? (
            <button type="button" className="ghost" disabled={busy} onClick={() => void remove()}>
              Remove from Claude Desktop
            </button>
          ) : null}
        </div>
      ) : (
        <p className="quiet">
          The desktop app adds Joy to Claude Desktop. The browser preview can&apos;t.
        </p>
      )}
      {status?.installed ? (
        <p className="quiet" role="status">
          Joy is in Claude Desktop{status.write ? ", with suggestions on" : ", read only"}. It needs
          Node.js on this computer, the same as the connector.
        </p>
      ) : null}
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
      <details>
        <summary>Using it in Claude Desktop</summary>
        <ol className="steps">
          <li>
            Make a Project in Claude Desktop for your series, and paste the instructions below.
          </li>
          <li>
            Ask about the scene you&apos;re writing. Claude looks it up in Joy before answering.
          </li>
          <li>When you like a revision, ask Claude to send it to Joy.</li>
          <li>
            In Joy, the change shows in the scene&apos;s margin with the old words struck through.
            Accept or reject each change. A snapshot of the earlier text is kept in Versions.
          </li>
        </ol>
        <pre className="snapshot-card">{PROJECT_INSTRUCTIONS}</pre>
      </details>
    </section>
  );
}

const PROJECT_INSTRUCTIONS = `You are my writing partner for the book I am writing in Joy.
Use the Joy tools before you answer: get_binder to find scenes, get_scene or get_chapter to read them, search_manuscript and search_canon to check facts.
Quote my text when you discuss it, and say which scene it is from.
Never assume you changed my manuscript. When I ask you to send a revision, use propose_scene_edit with short passages copied exactly from the scene. For new material use propose_new_scene, and for world notes use propose_canon_update. Tell me what you sent; I accept or reject it in Joy.
Keep my voice. Suggest, don't rewrite whole scenes unless I ask.`;
