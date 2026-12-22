import { useState } from "react";
import { JoyMark } from "@/components/JoyMark";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

/** A phone has no folders to choose from, so new projects go where the app keeps its files. */
export function PhoneWelcome() {
  const { recent, busy, error, createProject, openProject } = useProject();
  const [name, setName] = useState("Untitled novel");
  return (
    <main className="welcome">
      <div className="welcome-card">
        <JoyMark size={44} />
        <h1>Joy</h1>
        <p className="lede">Your book, wherever you are.</p>
        {error ? (
          <p className="banner" role="alert">
            {error}
          </p>
        ) : null}
        {recent.length > 0 ? (
          <section>
            <h2>Your projects</h2>
            {recent.map((item) => (
              <button
                className="phone-hit"
                type="button"
                key={item.path}
                disabled={busy}
                onClick={() => void openProject(item.path)}
              >
                {item.name}
              </button>
            ))}
          </section>
        ) : null}
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              try {
                const folder = await (await projectApi()).phoneFolder();
                await createProject(name.trim() || "Untitled novel", undefined, folder);
              } catch (failure) {
                useProject.setState({ error: errorMessage(failure) });
              }
            })();
          }}
        >
          <label className="field">
            <span>Project name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button className="primary" type="submit" disabled={busy}>
            New project
          </button>
          <p className="quiet">
            It is kept on this phone only. If you delete the app, the project goes with it.
          </p>
        </form>
      </div>
    </main>
  );
}
