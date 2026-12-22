import { useState } from "react";
import { LONG_LIMIT, type BookCompile } from "@/data/compile";
import {
  coverLetterDraft,
  pitchLength,
  queryDraft,
  synopsisDraft,
  type PitchPage,
} from "@/data/pitch";
import { useForm } from "@/state/form";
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
  const form = useForm();
  const [page, setPage] = useState<PitchPage>(form.pitch[0]!.id);
  const [note, setNote] = useState("");
  const guide = form.pitch.find((item) => item.id === page) ?? form.pitch[0]!;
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
          : form.id === "stories"
            ? coverLetterDraft(whole.title, words, book.penName)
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
      <h1>Sell the {form.id === "stories" ? "story" : form.book.toLowerCase()}</h1>
      <div className="segmented" role="group" aria-label="Page">
        {form.pitch.map((item) => (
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
          maxLength={guide.id === "synopsis" ? LONG_LIMIT : 8000}
          value={text}
          onChange={(event) => onChange({ ...book, [page]: event.target.value })}
        />
      </label>
      <p className="quiet">{pitchLength(guide, text)}</p>
      <div className="actions">
        {page !== "blurb" && !text.trim() ? (
          <button className="ghost" type="button" onClick={() => void start()}>
            {page === "synopsis"
              ? `Start from my ${form.chapter.toLowerCase()} synopses`
              : "Start the letter"}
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
