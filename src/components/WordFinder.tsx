import type { Editor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { loadThesaurus, type Meaning } from "@/data/thesaurus/thesaurus";

const KIND = { n: "noun", v: "verb", a: "adjective", r: "adverb" } as const;

export interface FoundWord {
  word: string;
  from: number;
  to: number;
  left: number;
  top: number;
}

/** The selected word, when the selection is one word or a short phrase in one paragraph. */
export function selectedWord(editor: Editor): Omit<FoundWord, "left" | "top"> | null {
  const { from, to, $from, $to } = editor.state.selection;
  if (from === to || !$from.sameParent($to)) return null;
  const text = editor.state.doc.textBetween(from, to);
  // A double click on some computers takes the space after the word too.
  const word = text.trim();
  if (!/^\p{L}[\p{L}'’-]*( \p{L}[\p{L}'’-]*){0,2}$/u.test(word)) return null;
  const start = from + text.indexOf(word);
  return { word, from: start, to: start + word.length };
}

/** Other words for the selected one, from the thesaurus inside the app. */
export function WordFinder({
  editor,
  found,
  onClose,
}: {
  editor: Editor;
  found: FoundWord;
  onClose: () => void;
}) {
  const [meanings, setMeanings] = useState<Meaning[] | null>(null);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    loadThesaurus()
      .then((book) => {
        if (live) setMeanings(book.lookUp(found.word));
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [found.word]);

  useEffect(() => {
    panel.current?.focus();
    const onDown = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [onClose]);

  function choose(word: string) {
    const { from, to } = found;
    // The page may have been changed from outside while the list was open.
    if (
      editor.state.doc.textBetween(from, Math.min(to, editor.state.doc.content.size)) === found.word
    ) {
      editor
        .chain()
        .focus()
        .insertContentAt({ from, to }, { type: "text", text: word, marks: marksAt() })
        .run();
    }
    onClose();
  }

  /** The new word keeps the old one's italics and margin note. */
  function marksAt() {
    const node = editor.state.doc.nodeAt(found.from);
    return node?.marks.map((mark) => mark.toJSON() as { type: string }) ?? [];
  }

  const row = (label: string, words: string[]) =>
    words.length > 0 ? (
      <p className="word-row">
        {label ? <span className="quiet">{label}</span> : null}
        {words.map((word) => (
          <button key={word} type="button" onClick={() => choose(word)}>
            {word}
          </button>
        ))}
      </p>
    ) : null;

  return (
    <div
      ref={panel}
      className="word-finder"
      role="dialog"
      aria-label={`Other words for ${found.word}`}
      tabIndex={-1}
      style={{ left: found.left, top: found.top }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
        editor.commands.focus();
      }}
    >
      {failed ? (
        <p>The thesaurus could not be opened.</p>
      ) : meanings === null ? (
        <p className="quiet">Looking.</p>
      ) : meanings.length === 0 ? (
        <p>Nothing for “{found.word}”.</p>
      ) : (
        meanings.map((item, index) => (
          <section key={index}>
            <p className="word-meaning">
              <em>{KIND[item.kind]}</em> {item.meaning}
            </p>
            {row("", item.same)}
            {row("Close", item.near)}
            {row("Opposite", item.opposite)}
          </section>
        ))
      )}
    </div>
  );
}
