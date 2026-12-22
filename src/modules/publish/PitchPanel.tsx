import { useState } from "react";
import type { BookCompile } from "@/data/compile";
import { PITCH_PAGES, pitchLength, queryDraft, synopsisDraft, type PitchPage } from "@/data/pitch";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";

/** The pages that sell a book. The writer writes them; Joy asks the questions and counts. */
export function PitchPanel({
  path,
  bookId,
  book,
  onChange,
  onClose,
  problem,
}: {
  path: string;
  bookId: string;
  book: BookCompile;
  onChange: (book: BookCompile) => void;
  onClose: () => void;
  problem: string;
}) {
  const [page, setPage] = useState<PitchPage>("blurb");
  const [note, setNote] = useState("");
  const guide = PITCH_PAGES.find((item) => item.id === page)!;
  const text = book[page] ?? "";

  async function start() {
    try {
      const whole = await (await projectApi()).readBook(path, bookId);
      const words = whole.chapters
        .flatMap((chapter) => chapter.scenes)
        .reduce((sum, scene) => sum + countWords(scene.body), 0);
      const draft =
        page === "synopsis"
          ? synopsisDraft(whole.chapters)
          : queryDraft({
              title: whole.title,
              words,
              blurb: book.blurb ?? "",
              penName: book.penName,
            });
      if (draft) onChange({ ...book, [page]: draft });
      else setNote("Your chapters have no synopses yet. Add them in the outline or on the board.");
    } catch (error) {
      setNote(errorMessage(error));
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied.");
    } catch {
      setNote("Joy could not copy it. Select the words and copy them.");
    }
  }

  return (
    <section className="publish-desk" aria-label="Blurb, synopsis, and query letter">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onClose}>
          Back to Publish
        </button>
      </header>
      <h1>Sell the book</h1>
      <div className="segmented" role="group" aria-label="Page">
        {PITCH_PAGES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === page}
            onClick={() => {
              setPage(item.id);
              setNote("");
            }}
          >
            {item.name}
          </button>
        ))}
      </div>
      <p>{guide.about}</p>
      <ul>
        {guide.asks.map((ask) => (
          <li key={ask}>{ask}</li>
        ))}
      </ul>
      <label className="field">
        <span>{guide.name}</span>
        <textarea
          rows={14}
          maxLength={8000}
          value={text}
          onChange={(event) => onChange({ ...book, [page]: event.target.value })}
        />
      </label>
      <p className="quiet">{pitchLength(guide, text)}</p>
      <div className="actions">
        {page !== "blurb" && !text.trim() ? (
          <button className="ghost" type="button" onClick={() => void start()}>
            {page === "synopsis" ? "Start from my chapter synopses" : "Start the letter"}
          </button>
        ) : null}
        <button
          className="primary"
          type="button"
          disabled={!text.trim()}
          onClick={() => void copy()}
        >
          Copy
        </button>
        <span role="status">{problem || note}</span>
      </div>
    </section>
  );
}
