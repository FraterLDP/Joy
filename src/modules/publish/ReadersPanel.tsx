import { useState } from "react";
import { chaptersOf } from "@/data/revision";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { flushEditor } from "@/state/editorBridge";
import { loadPictures, pictureAddress } from "@/state/pictures";
import { useProject } from "@/state/project";
import { importReaderComments, type ReaderImport } from "@/state/readerComments";

interface Letter {
  hello: string;
  chapterQuestions: string;
  endQuestions: string;
}

const USUAL: Letter = {
  hello:
    "Thank you for reading. Tell me what you felt as you read: where you were bored, lost, or could not stop. Leave the typing mistakes.",
  chapterQuestions: "Did you want to keep reading? Where did you drift?",
  endQuestions: "Which person will you remember?\nWhat would you cut?",
};

const letterKey = (bookId: string) => `joy-reader-letter-${bookId}`;

/** The letter is a convenience on this computer, not part of the book. */
function savedLetter(bookId: string): Letter {
  try {
    const kept = JSON.parse(localStorage.getItem(letterKey(bookId)) ?? "{}") as Partial<Letter>;
    return { ...USUAL, ...kept };
  } catch {
    return USUAL;
  }
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** A copy for beta readers, and the way their comments come home. */
export function ReadersPanel({
  bookId,
  bookTitle,
  author,
  onClose,
}: {
  bookId: string;
  bookTitle: string;
  author: string;
  onClose: () => void;
}) {
  const opened = useProject((state) => state.opened);
  const [letter, setLetter] = useState(() => savedLetter(bookId));
  const chapters = chaptersOf(opened?.nodes ?? [], bookId);
  const [through, setThrough] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ReaderImport | null>(null);

  function change(part: Partial<Letter>) {
    const next = { ...letter, ...part };
    setLetter(next);
    localStorage.setItem(letterKey(bookId), JSON.stringify(next));
  }

  async function save() {
    if (!opened) return;
    setBusy(true);
    setNote("");
    try {
      await flushEditor();
      const api = await projectApi();
      const [{ readerCopyHtml }, { exportFileName }] = await Promise.all([
        import("@/data/readerCopy/readerCopy"),
        import("@/data/exportBook"),
      ]);
      const chosen = through ? chapters.slice(0, through) : chapters;
      const pages = [];
      for (const chapter of chosen) {
        const scenes = [];
        for (const scene of chapter.scenes) {
          scenes.push({ id: scene.id, body: (await api.readScene(opened.path, scene.id)).body });
        }
        pages.push({ title: chapter.title, scenes });
      }
      const html = readerCopyHtml({
        bookId,
        copyId: crypto.randomUUID(),
        title: bookTitle,
        author,
        hello: letter.hello,
        chapterQuestions: lines(letter.chapterQuestions),
        endQuestions: lines(letter.endQuestions),
        pictures: Object.fromEntries(
          Object.entries(
            await loadPictures(
              opened.path,
              pages.flatMap((page) => page.scenes.map((scene) => scene.body)),
            ),
          ).map(([src, picture]) => [src, pictureAddress(picture)]),
        ),
        chapters: pages,
      });
      const name = exportFileName(`${bookTitle} - reader copy`, "md").replace(/\.md$/, ".html");
      const dest = await api.pickSave(name);
      if (dest) {
        await api.writeExportFile(dest, new TextEncoder().encode(html));
        setNote("Saved. Send the file to your readers.");
      }
    } catch (error) {
      setNote(`The copy was not saved. ${errorMessage(error)}`);
    }
    setBusy(false);
  }

  return (
    <section className="publish-desk" aria-label="Beta readers">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onClose}>
          Back to Publish
        </button>
      </header>
      <h1>Beta readers</h1>
      <p>
        Joy saves the book as one file that opens in a browser on a computer or an Android phone.
        Readers comment on any paragraph and send you back a small file. On an iPhone, the file can
        be read but not commented on.
      </p>
      <h2>1. Make the copy</h2>
      <label className="field">
        <span>A word to your readers</span>
        <textarea
          rows={4}
          value={letter.hello}
          onChange={(event) => change({ hello: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Ask after every chapter, one question on a line</span>
        <textarea
          rows={2}
          value={letter.chapterQuestions}
          onChange={(event) => change({ chapterQuestions: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Ask at the end</span>
        <textarea
          rows={3}
          value={letter.endQuestions}
          onChange={(event) => change({ endQuestions: event.target.value })}
        />
      </label>
      <label className="field">
        <span>How much of the book</span>
        <select value={through} onChange={(event) => setThrough(Number(event.target.value))}>
          <option value={0}>All of it</option>
          {chapters.slice(0, -1).map((chapter, index) => (
            <option key={chapter.id} value={index + 1}>
              Through {chapter.title}
            </option>
          ))}
        </select>
      </label>
      <p>
        <button
          className="primary"
          type="button"
          disabled={busy || chapters.length === 0}
          onClick={() => void save()}
        >
          Save the reader copy
        </button>{" "}
        <span role="status">{note}</span>
      </p>
      <p className="quiet">
        Your notes, synopses, and World are left out. The file is not locked, so send it only to
        people you trust with the book.
      </p>
      <h2>2. Bring the comments home</h2>
      <label className="field">
        <span>Comment files from readers</span>
        <input
          type="file"
          multiple
          accept=".txt,.json"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length === 0) return;
            setBusy(true);
            void importReaderComments(files)
              .then(setResult)
              .finally(() => setBusy(false));
          }}
        />
      </label>
      {result ? <Report result={result} /> : null}
    </section>
  );
}

function Report({ result }: { result: ReaderImport }) {
  const who = [...new Set(result.readers)].join(", ");
  return (
    <div role="status">
      {result.readers.length > 0 ? (
        <p>
          {result.added === 1 ? "1 comment is" : `${result.added.toLocaleString()} comments are`}{" "}
          now in the margins, from {who}. The revision desk lists them by chapter.
          {result.already > 0 ? ` ${result.already.toLocaleString()} were already there.` : ""}
        </p>
      ) : null}
      {result.problems.map((problem) => (
        <p key={problem}>{problem}</p>
      ))}
      {result.homeless.length > 0 ? (
        <>
          <p>These are about scenes that are no longer in the book:</p>
          <ul>
            {result.homeless.map((item) => (
              <li key={item.id}>
                {item.reader}, {item.chapter}: {item.quote ? `“${item.quote}” ` : ""}
                {item.text}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
