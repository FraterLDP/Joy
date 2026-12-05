import { useState } from "react";
import { useProject } from "@/state/project";

export function Welcome() {
  const recent = useProject((state) => state.recent);
  const createProject = useProject((state) => state.createProject);
  const openProject = useProject((state) => state.openProject);
  const error = useProject((state) => state.error);
  const busy = useProject((state) => state.busy);
  const [name, setName] = useState("Untitled novel");

  return (
    <main className="welcome">
      <div className="welcome-card">
        <h1 className="wordmark">Joy</h1>
        <p className="lede">
          A private desk for long stories. Your words stay in a folder on this computer.
        </p>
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
      </div>
    </main>
  );
}
