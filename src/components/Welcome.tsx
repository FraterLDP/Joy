import { useState } from "react";
import { OpenFromDrive } from "@/components/DriveSync";
import { AppUpdates } from "@/components/AppUpdates";
import { ReportProblem } from "@/components/ReportProblem";
import { SampleBook } from "@/components/SampleBook";
import { FormPicker } from "@/components/FormPicker";
import { ChapterList } from "@/components/ChapterList";
import { FORMS, formOf, type FormId } from "@/data/forms";
import { bookTitleFromFile } from "@/data/importTarget";
import {
  isScriptFile,
  MANUSCRIPT_FILES,
  readManuscriptFile,
  type ImportedChapter,
} from "@/data/importText";
import {
  filesFromZip,
  readScrivener,
  type ProjectFiles,
  type ScrivenerProject,
} from "@/data/scrivener";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

type Step = "choice" | "blank" | "import";

export function Welcome() {
  const recent = useProject((state) => state.recent);
  const openProject = useProject((state) => state.openProject);
  const restoreBackup = useProject((state) => state.restoreBackup);
  const error = useProject((state) => state.error);
  const busy = useProject((state) => state.busy);
  // Someone who has been here before sees their projects and the name field at once.
  const [step, setStep] = useState<Step>(() =>
    localStorage.getItem("joy-wizard") ? "blank" : "choice",
  );
  const [returning] = useState(() => Boolean(localStorage.getItem("joy-wizard")));

  return (
    <main className="welcome">
      <div className="welcome-card">
        <h1 className="wordmark">Joy</h1>
        <p className="lede">
          A private desk for writers. Your words stay in a folder on this computer.
        </p>
        {error ? (
          <p className="banner" role="alert">
            {error}
          </p>
        ) : null}
        {step === "choice" ? (
          <div className="welcome-choices">
            <button className="primary" type="button" onClick={() => setStep("blank")}>
              Start blank
            </button>
            <button className="ghost" type="button" onClick={() => setStep("import")}>
              Import a manuscript
            </button>
            <button
              className="texty"
              type="button"
              disabled={busy}
              onClick={() => void openProject()}
            >
              Open a Joy project
            </button>
            <SampleBook />
          </div>
        ) : null}
        {step === "blank" ? (
          <StartBlank onImport={() => setStep("import")} onBack={() => setStep("choice")} />
        ) : null}
        {step === "import" ? (
          <ImportManuscript onBack={() => setStep(returning ? "blank" : "choice")} />
        ) : null}
        {step !== "import" && recent.length > 0 ? (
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
        {step !== "import" ? (
          <OpenFromDrive folder={async () => (await projectApi()).pickDirectory()} />
        ) : null}
        {step !== "import" ? (
          <button
            className="texty"
            type="button"
            disabled={busy}
            onClick={() => void restoreBackup()}
          >
            Restore from a backup
          </button>
        ) : null}
        {step === "blank" ? <SampleBook /> : null}
        <AppUpdates />
        <details className="welcome-report">
          <summary>Report a problem</summary>
          <ReportProblem />
        </details>
      </div>
    </main>
  );
}

function StartBlank({ onImport, onBack }: { onImport: () => void; onBack: () => void }) {
  const createProject = useProject((state) => state.createProject);
  const openProject = useProject((state) => state.openProject);
  const busy = useProject((state) => state.busy);
  const [form, setForm] = useState<FormId>("novel");
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? formOf(form).untitled;
  const [returning] = useState(() => Boolean(localStorage.getItem("joy-wizard")));
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        localStorage.setItem("joy-wizard", "done");
        void createProject(name, undefined, undefined, form);
      }}
    >
      <FormPicker form={form} onPick={setForm} />
      <label className="field">
        <span>Project name</span>
        <input value={name} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <p className="quiet">Next, choose where to keep the project folder.</p>
      <div className="actions">
        <button className="primary" type="submit" disabled={busy}>
          Start a project
        </button>
        {returning ? (
          <>
            <button
              className="ghost"
              type="button"
              disabled={busy}
              onClick={() => void openProject()}
            >
              Open a folder
            </button>
            <button className="ghost" type="button" disabled={busy} onClick={onImport}>
              Import a manuscript
            </button>
          </>
        ) : (
          <button className="texty" type="button" onClick={onBack}>
            Back
          </button>
        )}
      </div>
    </form>
  );
}

/** Pick a file, look over what Joy found in it, name the book, and start on its first page. */
function ImportManuscript({ onBack }: { onBack: () => void }) {
  const createProject = useProject((state) => state.createProject);
  const busy = useProject((state) => state.busy);
  const [chapters, setChapters] = useState<ImportedChapter[]>([]);
  const [keepFront, setKeepFront] = useState(true);
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState("");
  const [form, setForm] = useState<FormId>("novel");
  /** What a Scrivener project brings besides its chapters. */
  const [extra, setExtra] = useState<ScrivenerProject | null>(null);
  const kept = chapters.filter((chapter) => !chapter.frontMatter || keepFront);

  async function show(load: () => Promise<{ title: string; chapters: ImportedChapter[] } | null>) {
    setReading(true);
    setNote("");
    setChapters([]);
    setExtra(null);
    try {
      const found = await load();
      if (!found) return;
      setChapters(found.chapters);
      setKeepFront(true);
      setTitle(found.title);
      setFolder(null);
      if (!found.chapters.length) setNote("There are no written pages in that file.");
    } catch (error) {
      setNote(`Joy could not read that. ${errorMessage(error)}`);
    } finally {
      setReading(false);
    }
  }

  async function scrivener(files: ProjectFiles) {
    const project = await readScrivener(files);
    setExtra(project);
    return project;
  }

  const read = (file: File) => {
    if (isScriptFile(file.name)) setForm("script");
    else setForm((current) => (current === "script" ? "novel" : current));
    return show(async () =>
      /\.zip$/i.test(file.name)
        ? scrivener(await filesFromZip(await file.arrayBuffer()))
        : { title: bookTitleFromFile(file.name), chapters: await readManuscriptFile(file) },
    );
  };
  const pick = () =>
    show(async () => {
      const files = await (await projectApi()).pickScrivener();
      return files ? scrivener(files) : null;
    });

  return (
    <form
      className="stack import-first"
      onSubmit={(event) => {
        event.preventDefault();
        if (!kept.length) return;
        localStorage.setItem("joy-wizard", "done");
        const bookTitle = title.trim() || "Imported book";
        void createProject(
          folder ?? bookTitle,
          {
            title: bookTitle,
            chapters: kept,
            library: extra?.library,
            entries: extra?.entries,
          },
          undefined,
          form,
        );
      }}
    >
      <label className="field">
        <span>Your manuscript</span>
        <input
          type="file"
          aria-label="Choose a manuscript"
          accept={`${MANUSCRIPT_FILES},.zip`}
          disabled={reading || busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
          }}
        />
      </label>
      <p className="quiet">
        Word, PDF, Markdown, plain text, a zipped Scrivener project, or a Final Draft or Fountain
        script. Joy copies the words. Your file stays as it is, and nothing leaves this computer.
      </p>
      <button
        className="ghost"
        type="button"
        disabled={reading || busy}
        onClick={() => void pick()}
      >
        Choose a Scrivener project
      </button>
      {reading ? <p role="status">Reading the manuscript…</p> : null}
      {note ? <p role="status">{note}</p> : null}
      {chapters.length > 0 ? (
        <>
          <ChapterList chapters={chapters} keepFront={keepFront} onKeepFront={setKeepFront} />
          {extra ? <ScrivenerExtras project={extra} /> : null}
          <label className="field">
            <span>Kind of project</span>
            <select value={form} onChange={(event) => setForm(event.target.value as FormId)}>
              {FORMS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Book title</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="field">
            <span>Project folder name</span>
            <input value={folder ?? title} onChange={(event) => setFolder(event.target.value)} />
          </label>
          <p className="quiet">
            Next, choose where to keep the folder. Names that Joy finds will wait in World, under
            Fill from book.
          </p>
        </>
      ) : null}
      <div className="actions">
        {chapters.length > 0 ? (
          <button className="primary" type="submit" disabled={busy || !kept.length}>
            {busy ? "Importing…" : "Import and open"}
          </button>
        ) : null}
        <button className="texty" type="button" disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
}

/** What comes along from Scrivener, and what does not, before anything is made. */
function ScrivenerExtras({ project }: { project: ScrivenerProject }) {
  const count = (type: string) => project.entries.filter((item) => item.entryType === type).length;
  const say = (n: number, one: string, many: string) =>
    `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const also = [
    project.library.length
      ? `${say(project.library.length, "research page", "research pages")} for the Library`
      : "",
    count("character") ? `${say(count("character"), "character", "characters")} for World` : "",
    count("place") ? `${say(count("place"), "place", "places")} for World` : "",
  ].filter(Boolean);
  return (
    <>
      <p className="quiet">
        Synopses, statuses, labels, comments and notes come with their scenes.
        {also.length ? ` Also ${also.join(", ")}.` : ""}
      </p>
      {project.left.length ? (
        <p className="quiet">
          Joy cannot hold {project.left.length === 1 ? "this file" : "these files"}, so keep the
          Scrivener project for {project.left.length === 1 ? "it" : "them"}:{" "}
          {project.left.slice(0, 8).join(", ")}
          {project.left.length > 8 ? `, and ${project.left.length - 8} more` : ""}.
        </p>
      ) : null}
    </>
  );
}
