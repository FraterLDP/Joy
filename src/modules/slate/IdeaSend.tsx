import { useEffect, useMemo, useState } from "react";
import { emptyBoard, type PlotBoard } from "@/data/plot";
import { booksIn, chaptersIn, entryTypeFor, type IdeaTarget, type SlateIdea } from "@/data/slate";
import { templatesFor } from "@/data/templates";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useSlate, type SendChoice } from "@/state/slate";
import { useWorld } from "@/state/world";

const NEW_CHAPTER = "__new__";
const NO_CHAPTER = "__none__";

/**
 * Sends one idea into a work in progress: a draft scene, a plot card or a canon card.
 * The idea is copied there; the session it came from is never touched.
 */
export function IdeaSend({ idea, onDone }: { idea: SlateIdea; onDone: () => void }) {
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const path = useSlate((state) => state.path);
  const sendIdea = useSlate((state) => state.sendIdea);
  const custom = useWorld((state) => state.bundle.templates);
  const templates = useMemo(() => templatesFor(custom), [custom]);
  const books = useMemo(() => booksIn(nodes), [nodes]);

  const [target, setTarget] = useState<IdeaTarget>(
    idea.kind === "character" || idea.kind === "place"
      ? "canon"
      : idea.kind === "plot"
        ? "plot"
        : "scene",
  );
  const [bookPick, setBookPick] = useState<string | null>(null);
  const bookId =
    bookPick && books.some((book) => book.id === bookPick) ? bookPick : (books[0]?.id ?? "");
  const chapters = useMemo(() => (bookId ? chaptersIn(nodes, bookId) : []), [nodes, bookId]);
  const [chapterPick, setChapterPick] = useState<{ bookId: string; id: string } | null>(null);
  // Until a chapter is picked, start from the last one in the book, usually the one in progress.
  const chapterId =
    chapterPick &&
    chapterPick.bookId === bookId &&
    (chapterPick.id === NEW_CHAPTER || chapters.some((chapter) => chapter.id === chapterPick.id))
      ? chapterPick.id
      : (chapters[chapters.length - 1]?.id ?? NEW_CHAPTER);
  const [board, setBoard] = useState<PlotBoard | null>(null);
  const [plotlineId, setPlotlineId] = useState("");
  const [plotChapter, setPlotChapter] = useState(NO_CHAPTER);
  const wanted = entryTypeFor(idea.kind);
  const [entryType, setEntryType] = useState(
    templates.some((item) => item.id === wanted) ? wanted : (templates[0]?.id ?? "lore"),
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target !== "plot" || !path || board) return;
    let live = true;
    void (async () => {
      try {
        const loaded = await (await projectApi()).loadBoard(path);
        if (!live) return;
        setBoard(loaded);
        setPlotlineId(loaded.plotlines[0]?.id ?? "");
      } catch {
        if (live) setBoard(emptyBoard());
      }
    })();
    return () => {
      live = false;
    };
  }, [target, path, board]);

  const allChapters = useMemo(
    () =>
      books.flatMap((book) =>
        chaptersIn(nodes, book.id).map((chapter) => ({
          id: chapter.id,
          title: `${chapter.title} (${book.title})`,
        })),
      ),
    [books, nodes],
  );

  const canSend = !busy && (target !== "scene" || Boolean(bookId));

  async function send() {
    let choice: SendChoice;
    if (target === "scene") {
      choice = { target: "scene", bookId, chapterId: chapterId === NEW_CHAPTER ? null : chapterId };
    } else if (target === "plot") {
      choice = {
        target: "plot",
        plotlineId: plotlineId || null,
        chapterId: plotChapter === NO_CHAPTER ? null : plotChapter,
      };
    } else {
      choice = { target: "canon", entryType };
    }
    setBusy(true);
    const placed = await sendIdea(idea.id, choice);
    setBusy(false);
    if (placed) onDone();
  }

  return (
    <div className="slate-send" role="group" aria-label="Send this idea to a book">
      <div className="segmented" role="group" aria-label="Send as">
        <button type="button" aria-pressed={target === "scene"} onClick={() => setTarget("scene")}>
          Draft scene
        </button>
        <button type="button" aria-pressed={target === "plot"} onClick={() => setTarget("plot")}>
          Plot card
        </button>
        <button type="button" aria-pressed={target === "canon"} onClick={() => setTarget("canon")}>
          Canon card
        </button>
      </div>

      {target === "scene" ? (
        books.length === 0 ? (
          <p className="quiet">This project has no book yet. Add one in Write first.</p>
        ) : (
          <div className="slate-form-row">
            <label className="field">
              <span>Book</span>
              <select
                aria-label="Book"
                value={bookId}
                onChange={(event) => setBookPick(event.target.value)}
              >
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Chapter</span>
              <select
                aria-label="Chapter"
                value={chapterId}
                onChange={(event) => setChapterPick({ bookId, id: event.target.value })}
              >
                {chapters.map((chapter) => (
                  <option key={chapter.id} value={chapter.id}>
                    {chapter.title}
                  </option>
                ))}
                <option value={NEW_CHAPTER}>New chapter: From Blank Slate</option>
              </select>
            </label>
          </div>
        )
      ) : null}

      {target === "plot" ? (
        <div className="slate-form-row">
          <label className="field">
            <span>Plot line</span>
            <select
              aria-label="Plot line"
              value={plotlineId}
              disabled={!board}
              onChange={(event) => setPlotlineId(event.target.value)}
            >
              {board && board.plotlines.length === 0 ? <option value="">Main (new)</option> : null}
              {(board?.plotlines ?? []).map((line) => (
                <option key={line.id} value={line.id}>
                  {line.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Chapter</span>
            <select
              aria-label="Plot chapter"
              value={plotChapter}
              onChange={(event) => setPlotChapter(event.target.value)}
            >
              <option value={NO_CHAPTER}>Not in a chapter yet</option>
              {allChapters.map((chapter) => (
                <option key={chapter.id} value={chapter.id}>
                  {chapter.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {target === "canon" ? (
        <div className="slate-form-row">
          <label className="field">
            <span>Entry type</span>
            <select
              aria-label="Entry type"
              value={entryType}
              onChange={(event) => setEntryType(event.target.value)}
            >
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      <div className="actions">
        <button className="primary" type="button" disabled={!canSend} onClick={() => void send()}>
          {busy ? "Sending…" : "Send"}
        </button>
        <button className="texty" type="button" onClick={onDone}>
          Cancel
        </button>
        <span className="quiet">
          A copy goes to the book. The idea and its session stay as they are.
        </span>
      </div>
    </div>
  );
}
