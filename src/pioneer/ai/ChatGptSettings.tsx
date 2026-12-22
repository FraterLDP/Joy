import { useState } from "react";
import { isTauri } from "@/persistence/api";
import {
  connectChatGpt,
  disconnectChatGpt,
  refreshChatGpt,
  useChatGpt,
  useLoadChatGpt,
} from "./chatgpt";

export function ChatGptSettings({ connected }: { connected: boolean }) {
  useLoadChatGpt();
  const account = useChatGpt();
  const [registration, setRegistration] = useState("");
  const busy = account.phase !== "idle";

  return (
    <section aria-label="ChatGPT account">
      <h3>ChatGPT account</h3>
      <p className="quiet">Use an eligible ChatGPT plan for Writing chat and Brainstorm.</p>
      {account.active ? <p>Signed in as {account.active.label}.</p> : null}
      {!isTauri() ? (
        <p className="quiet">Continue with ChatGPT is available in the Windows desktop app.</p>
      ) : (
        <>
          {account.saved.length > 0 ? (
            <label className="field">
              <span>ChatGPT registration</span>
              <select
                value={registration}
                disabled={busy}
                onChange={(event) => setRegistration(event.target.value)}
              >
                <option value="">Add account</option>
                {account.saved.map((saved, index) => (
                  <option key={saved.clientId} value={saved.clientId}>
                    {saved.label} · {index + 1}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void connectChatGpt(registration || null)}
            >
              {account.phase === "signing-in" ? "Waiting for browser…" : "Continue with ChatGPT"}
            </button>
            {account.active ? (
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() => void disconnectChatGpt()}
              >
                Sign out of ChatGPT
              </button>
            ) : null}
            {account.active && account.message ? (
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() => void refreshChatGpt()}
              >
                Reload ChatGPT models
              </button>
            ) : null}
          </div>
          {account.active && !connected ? (
            <p className="quiet">
              Choose “My own AI account” above to send to ChatGPT from this project.
            </p>
          ) : null}
          {account.message ? <p role="status">{account.message}</p> : null}
        </>
      )}
    </section>
  );
}
