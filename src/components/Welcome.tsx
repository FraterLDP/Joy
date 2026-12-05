import { useState } from "react";
import { AppUpdates } from "@/components/AppUpdates";
import { useProject } from "@/state/project";

import { CloudProjects } from "@/mobile/CloudProjects";
import { JoyMark } from "./JoyMark";
import { localRoot, rememberLocation } from "@/mobile/locations";
export function Welcome({ phone = false }: { phone?: boolean }) {
  const recent = useProject((state) => state.recent);
  const createProject = useProject((state) => state.createProject);
  const openProject = useProject((state) => state.openProject);
  const error = useProject((state) => state.error);
  const busy = useProject((state) => state.busy);
  const [name, setName] = useState("Untitled novel");
  const [step, setStep] = useState<"choice" | "ai" | "desk">(() =>
    localStorage.getItem("joy-wizard") ? "desk" : "choice",
  );
  const [wantsImport, setWantsImport] = useState(false);

  function finishWizard(choice: string) {
    localStorage.setItem("joy-ai-choice", choice);
    localStorage.setItem("joy-wizard", "done");
    if (wantsImport) sessionStorage.setItem("joy-open-import", "1");
    setStep("desk");
  }

  if (phone)
    return (
      <main className="welcome">
        <div className="welcome-card">
          <JoyMark size={44} />
          <h1>Joy</h1>
          <p className="lede">Your writing desk.</p>
          {error && <p role="alert">{error}</p>}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await createProject(name, await localRoot());
                const opened = useProject.getState().opened;
                if (opened) rememberLocation({ kind: "local", path: opened.path });
              } catch (err) {
                useProject.setState({ error: String(err) });
              }
            }}
          >
            <label className="field">
              Project name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <p className="quiet">Keep on this phone only</p>
            <button className="primary" disabled={busy}>
              New project
            </button>
          </form>
          <CloudProjects name={name} />
          {recent.map((item) => (
            <button
              className="phone-hit"
              key={item.path}
              onClick={() => void openProject(item.path)}
            >
              {item.name}
            </button>
          ))}
        </div>
      </main>
    );
  return (
    <main className="welcome">
      <div className="welcome-card">
        <h1 className="wordmark">Joy</h1>
        <p className="lede">
          A private desk for long stories. Your words stay in a folder on this computer.
        </p>
        {step === "choice" ? (
          <div className="actions">
            <button className="primary" type="button" onClick={() => setStep("ai")}>
              Start blank
            </button>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                setWantsImport(true);
                setStep("ai");
              }}
            >
              Import
            </button>
          </div>
        ) : null}
        {step === "ai" ? (
          <div className="stack">
            <p>
              AI can stay off. Vault means a model on this computer, later. Connected means a
              provider, later. Nothing connects now.
            </p>
            <button className="primary" type="button" onClick={() => finishWizard("off")}>
              Leave AI off
            </button>
            <button className="ghost" type="button" onClick={() => finishWizard("vault")}>
              Vault
            </button>
            <button className="ghost" type="button" onClick={() => finishWizard("connected")}>
              Connected
            </button>
            <button className="ghost" type="button" onClick={() => finishWizard("skip")}>
              Skip
            </button>
          </div>
        ) : null}
        {step === "desk" ? (
          <>
            {error ? (
              <p className="banner" role="alert">
                {error}
              </p>
            ) : null}
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                void createProject(name);
              }}
            >
              <label className="field">
                <span>Project name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <div className="actions">
                <button className="primary" type="submit" disabled={busy}>
                  Start a project
                </button>
                <button
                  className="ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => void openProject()}
                >
                  Open a folder
                </button>
              </div>
            </form>
            {recent.length > 0 ? (
              <>
                <p className="quiet">Recent</p>
                <ul className="recent">
                  {recent.map((item) => (
                    <li key={item.path}>
                      <button type="button" onClick={() => void openProject(item.path)}>
                        <strong>{item.name}</strong>
                        <div className="quiet">{item.path}</div>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        ) : null}
        <AppUpdates />
      </div>
    </main>
  );
}
