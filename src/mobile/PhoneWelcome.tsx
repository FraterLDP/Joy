import { useState } from "react";
import { OpenFromDrive } from "@/components/DriveSync";
import { FormPicker } from "@/components/FormPicker";
import { formOf, type FormId } from "@/data/forms";
import { JoyMark } from "@/components/JoyMark";
import { ReportProblem } from "@/components/ReportProblem";
import { SampleBook } from "@/components/SampleBook";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useDrive } from "@/state/drive";
import { useProject } from "@/state/project";

/** A phone has no folders to choose from, so new projects go where the app keeps its files. */
export function PhoneWelcome() {
  const { recent, busy, error, createProject, openProject } = useProject();
  const drive = useDrive((state) => state.status.available);
  const [form, setForm] = useState<FormId>("novel");
  const [typed, setName] = useState<string | null>(null);
  const name = typed ?? formOf(form).untitled;
  return (
    <main className="welcome">
      <div className="welcome-card">
        <JoyMark size={44} />
        <h1>Joy</h1>
        <p className="lede">Your writing, wherever you are.</p>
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
                await createProject(name.trim() || formOf(form).untitled, undefined, folder, form);
              } catch (failure) {
                useProject.setState({ error: errorMessage(failure) });
              }
            })();
          }}
        >
          <FormPicker form={form} onPick={setForm} />
          <label className="field">
            <span>Project name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <button className="primary" type="submit" disabled={busy}>
            New project
          </button>
          <p className="quiet">
            {drive
              ? "It is kept on this phone only until you turn on Google Drive in Settings."
              : "It is kept on this phone only. If you delete the app, the project goes with it."}
          </p>
        </form>
        <OpenFromDrive folder={async () => (await projectApi()).phoneFolder()} />
        <SampleBook folder={async () => (await projectApi()).phoneFolder()} />
        <details className="welcome-report">
          <summary>Report a problem</summary>
          <ReportProblem />
        </details>
      </div>
    </main>
  );
}
