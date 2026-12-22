import { useState } from "react";
import { AppUpdates } from "@/components/AppUpdates";
import { ChapterList } from "@/components/ChapterList";
import { bookTitleFromFile } from "@/data/importTarget";
import { MANUSCRIPT_FILES, readManuscriptFile, type ImportedChapter } from "@/data/importText";
import { errorMessage } from "@/lib/message";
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
          A private desk for long stories. Your words stay in a folder on this computer.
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
          <button
            className="texty"
            type="button"
            disabled={busy}
            onClick={() => void restoreBackup()}
          >
            Restore from a backup
          </button>
        ) : null}
        <AppUpdates />
      </div>
    </main>
  );
}

function StartBlank({ onImport, onBack }: { onImport: () => void; onBack: () => void }) {
  const createProject = useProject((state) => state.createProject);
  const openProject = useProject((state) => state.openProject);
  const busy = useProject((state) => state.busy);
  const [name, setName] = useState("Untitled novel");
  const [returning] = useState(() => Boolean(localStorage.getItem("joy-wizard")));
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        localStorage.setItem("joy-wizard", "done");
        void createProject(name);
      }}
    >
      <label className="field">
        <span>Project name</span>
        <input value={name} onChange={(event) => setName(event.target.value)} />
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
  const kept = chapters.filter((chapter) => !chapter.frontMatter || keepFront);

  async function read(file: File) {
    setReading(true);
    setNote("");
    setChapters([]);
    try {
      const found = await readManuscriptFile(file);
      setChapters(found);
      setKeepFront(true);
      setTitle(bookTitleFromFile(file.name));
      setFolder(null);
      if (!found.length) setNote("There is no text in that file.");
    } catch (error) {
      setNote(`Joy could not read that file. ${errorMessage(error)}`);
    } finally {
      setReading(false);
    }
  }

  return (
    <form
      className="stack import-first"
      onSubmit={(event) => {
        event.preventDefault();
        if (!kept.length) return;
        localStorage.setItem("joy-wizard", "done");
        const bookTitle = title.trim() || "Imported book";
        void createProject(folder ?? bookTitle, { title: bookTitle, chapters: kept });
      }}
    >
      <label className="field">
        <span>Your manuscript</span>
        <input
          type="file"
          aria-label="Choose a manuscript"
          accept={MANUSCRIPT_FILES}
          disabled={reading || busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void read(file);
          }}
        />
      </label>
      <p className="quiet">
        Word, PDF, Markdown or plain text. Joy copies the words. Your file stays as it is, and
        nothing leaves this computer.
      </p>
      {reading ? <p role="status">Reading the manuscript…</p> : null}
      {note ? <p role="status">{note}</p> : null}
      {chapters.length > 0 ? (
        <>
          <ChapterList chapters={chapters} keepFront={keepFront} onKeepFront={setKeepFront} />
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
