import { aiAvailable } from "@joy/ai";
import { useState } from "react";
import { recordStart, statement, summarize, usedAi } from "@/data/aiRecord";
import { exportFileName } from "@/data/exportBook";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useRecord } from "@/state/aiRecord";
import { useProject } from "@/state/project";

/** What Joy can say about how the book was written, and a statement to save. */
export function ProjectRecord() {
  const opened = useProject((state) => state.opened);
  const history = useProject((state) => state.history);
  const { path, rows, unreadable } = useRecord();
  const [shown, setShown] = useState(false);
  const [note, setNote] = useState("");
  if (!opened || path !== opened.path) return null;

  const { nodes, manifest } = opened;
  const start = recordStart(rows, manifest.created);
  const lines = summarize(rows);
  // The edition without AI does not bring it up, unless this book has some on record.
  const speak = aiAvailable() || usedAi(rows);
  const inside = (id: string): number =>
    nodes
      .filter((node) => node.parentId === id)
      .reduce((sum, n) => sum + (n.kind === "scene" ? n.wordCount : 0) + inside(n.id), 0);
  const text = () =>
    statement(rows, {
      project: manifest.name,
      created: manifest.created,
      books: nodes
        .filter((node) => node.kind === "book")
        .map((book) => ({ title: book.title, words: inside(book.id) })),
      days: history.days,
      unreadable,
      now: new Date().toISOString(),
    });

  async function save() {
    try {
      const api = await projectApi();
      const name = exportFileName(`${manifest.name} - how it was written`, "md");
      const dest = await api.pickSave(name.replace(/\.md$/, ".txt"));
      if (!dest) return;
      await api.writeExportFile(dest, new TextEncoder().encode(text()));
      setNote("Saved. Read it through before you sign it.");
    } catch (error) {
      setNote(`The statement was not saved. ${errorMessage(error)}`);
    }
  }

  return (
    <section id="record">
      <h2>How this project was written</h2>
      <p className="quiet">
        Joy keeps a dated record in the project folder, for when an agent, publisher or contest
        asks. It holds no text from your book, and nobody sees it unless you send it.
      </p>
      {speak ? (
        lines.length ? (
          <ul>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <p>No use of AI is on record.</p>
        )
      ) : null}
      {start && !start.whole ? (
        <p className="quiet">
          The record began on {new Date(start.at).toLocaleDateString()}, after the project was made.
          It cannot speak for the time before.
        </p>
      ) : null}
      <div className="actions">
        <button className="ghost" type="button" disabled={!start} onClick={() => void save()}>
          Save a statement
        </button>
        <button
          className="texty"
          type="button"
          disabled={!start}
          aria-expanded={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? "Hide it" : "Read it first"}
        </button>
      </div>
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
      {shown ? (
        <pre aria-label="The statement" tabIndex={0}>
          {text()}
        </pre>
      ) : null}
    </section>
  );
}
