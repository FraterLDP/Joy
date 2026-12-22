import { useEffect, useMemo, useState } from "react";
import {
  chaptersOf,
  emptyRevision,
  revisionRows,
  USUAL_PASSES,
  type RevisionFile,
  type RevisionFlag,
  type RevisionPass,
  type RevisionScene,
} from "@/data/revision";
import type { NodeMeta } from "@/data/types";
import { errorMessage } from "@/lib/message";
import { useContinuity } from "@/modules/canon/useContinuity";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";

const KIND: Record<RevisionFlag["kind"], string> = {
  mark: "Marked",
  note: "Note",
  continuity: "Continuity",
  empty: "Empty",
  length: "Length",
  style: "Words",
};

/** Reading the book again, one question at a time, with everything still waiting in each chapter. */
export function RevisionDesk({
  path,
  nodes,
  bookId,
  onClose,
}: {
  path: string;
  nodes: NodeMeta[];
  bookId: string | null;
  onClose: () => void;
}) {
  const books = nodes.filter((node) => node.kind === "book").sort((a, b) => a.order - b.order);
  const [chosen, setChosen] = useState(bookId ?? books[0]?.id ?? "");
  const [file, setFile] = useState<RevisionFile | null>(null);
  const [scenes, setScenes] = useState<Map<string, RevisionScene> | null>(null);
  const [passId, setPassId] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [todo, setTodo] = useState("");
  const continuity = useContinuity().open;
  const selectScene = useProject((state) => state.selectScene);
  const chapters = useMemo(() => chaptersOf(nodes, chosen), [nodes, chosen]);

  useEffect(() => {
    let live = true;
    void projectApi()
      .then((api) => api.loadRevision(path))
      .then((next) => {
        if (live) setFile(next);
      })
      .catch((error: unknown) => {
        if (!live) return;
        setFile(emptyRevision());
        setNote(errorMessage(error));
      });
    return () => {
      live = false;
    };
  }, [path]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const api = await projectApi();
      const found = new Map<string, RevisionScene>();
      try {
        for (const scene of chapters.flatMap((chapter) => chapter.scenes)) {
          const page = await api.readScene(path, scene.id);
          if (!live) return;
          found.set(scene.id, { ...scene, body: page.body, notes: page.notes });
        }
        setScenes(found);
      } catch (error) {
        if (live) setNote(errorMessage(error));
      }
    })();
    return () => {
      live = false;
    };
  }, [chapters, path]);

  const rows = useMemo(
    () =>
      scenes
        ? revisionRows(
            chapters.map((chapter) => ({
              ...chapter,
              scenes: chapter.scenes.flatMap((scene) => scenes.get(scene.id) ?? []),
            })),
            continuity,
          )
        : null,
    [chapters, continuity, scenes],
  );

  async function save(next: RevisionFile) {
    const before = file;
    setFile(next);
    try {
      await (await projectApi()).writeRevision(path, next);
      setNote("");
    } catch (error) {
      setFile(before);
      setNote(`That was not saved. ${errorMessage(error)}`);
    }
  }

  function go(sceneId: string, find?: string) {
    useUi.getState().seekText(find ? { sceneId, text: find } : null);
    onClose();
    void selectScene(sceneId);
  }

  if (!file || !rows) return <p className="lede">{note || "Joy is reading the book."}</p>;

  const pass = file.passes.find((item) => item.id === passId) ?? file.passes[0] ?? null;
  const setPass = (id: string, change: Partial<RevisionPass>) =>
    void save({
      ...file,
      passes: file.passes.map((item) => (item.id === id ? { ...item, ...change } : item)),
    });
  const read = (item: RevisionPass) =>
    chapters.filter((chapter) => item.chapters.includes(chapter.id)).length;
  const waiting = rows.reduce((sum, row) => sum + row.flags.length, 0);

  return (
    <div className="revision" role="region" aria-label="Revision desk" tabIndex={0}>
      <div className="revision-main">
        <header>
          <h1>Revision</h1>
          {books.length > 1 ? (
            <select
              aria-label="Book"
              value={chosen}
              onChange={(event) => setChosen(event.target.value)}
            >
              {books.map((book) => (
                <option key={book.id} value={book.id}>
                  {book.title}
                </option>
              ))}
            </select>
          ) : null}
        </header>
        {note ? <p role="alert">{note}</p> : null}

        {file.passes.length === 0 ? (
          <div className="revision-start">
            <p>
              Read the book more than once, with one question each time. Joy can set up five passes:{" "}
              {USUAL_PASSES.map((item) => item.name.toLowerCase()).join(", ")}. You can change them.
            </p>
            <button
              className="primary"
              type="button"
              onClick={() =>
                void save({
                  ...file,
                  passes: USUAL_PASSES.map((item) => ({
                    ...item,
                    id: crypto.randomUUID(),
                    chapters: [],
                  })),
                })
              }
            >
              Set up five passes
            </button>
          </div>
        ) : (
          <div className="revision-passes" role="group" aria-label="Passes">
            {file.passes.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === pass?.id}
                onClick={() => setPassId(item.id)}
              >
                {item.name}
                <span>
                  {read(item)} of {chapters.length}
                </span>
              </button>
            ))}
            <button
              type="button"
              className="add"
              onClick={() => {
                const id = crypto.randomUUID();
                setPassId(id);
                void save({
                  ...file,
                  passes: [...file.passes, { id, name: "New pass", ask: "", chapters: [] }],
                });
              }}
            >
              Add a pass
            </button>
          </div>
        )}

        {pass ? (
          <div className="revision-ask" key={pass.id}>
            <input
              aria-label="Pass name"
              defaultValue={pass.name}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name && name !== pass.name) setPass(pass.id, { name });
              }}
            />
            <input
              aria-label="What to look for"
              placeholder="What are you looking for?"
              defaultValue={pass.ask}
              onBlur={(event) => {
                if (event.target.value.trim() !== pass.ask)
                  setPass(pass.id, { ask: event.target.value.trim() });
              }}
            />
            <button
              type="button"
              className="texty"
              onClick={() =>
                void save({ ...file, passes: file.passes.filter((item) => item.id !== pass.id) })
              }
            >
              Remove pass
            </button>
          </div>
        ) : null}

        <ul className="revision-chapters" aria-label="Chapters">
          {rows.map((row) => {
            const shown = open === row.id;
            return (
              <li key={row.id}>
                <div className="revision-row">
                  {pass ? (
                    <input
                      type="checkbox"
                      aria-label={`${row.title} read for ${pass.name}`}
                      checked={pass.chapters.includes(row.id)}
                      onChange={(event) =>
                        setPass(pass.id, {
                          chapters: event.target.checked
                            ? [...pass.chapters, row.id]
                            : pass.chapters.filter((id) => id !== row.id),
                        })
                      }
                    />
                  ) : null}
                  <button
                    type="button"
                    className="outline-title"
                    disabled={!row.firstSceneId}
                    onClick={() => row.firstSceneId && go(row.firstSceneId)}
                  >
                    {row.title}
                  </button>
                  <span className="quiet">{row.words.toLocaleString()} words</span>
                  {row.flags.length > 0 ? (
                    <button
                      type="button"
                      className="flag-count"
                      aria-expanded={shown}
                      aria-label={`${row.flags.length} waiting in ${row.title}`}
                      onClick={() => setOpen(shown ? null : row.id)}
                    >
                      {row.flags.length} waiting
                    </button>
                  ) : (
                    <span className="quiet">Clear</span>
                  )}
                </div>
                {shown ? (
                  <ul className="revision-flags">
                    {row.flags.map((flag, index) => (
                      <li key={index}>
                        <span className="quiet">{KIND[flag.kind]}</span>
                        {flag.sceneId ? (
                          <button type="button" onClick={() => go(flag.sceneId!, flag.find)}>
                            {flag.text}
                          </button>
                        ) : (
                          <span>{flag.text}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
        <p className="quiet">
          {waiting === 0
            ? "Nothing is waiting. "
            : `${waiting.toLocaleString()} ${waiting === 1 ? "thing is" : "things are"} waiting. `}
          Write TK, TODO, or a note in [square brackets] on the page, and it is listed here.
        </p>
      </div>

      <aside className="revision-todos" aria-label="To do">
        <h2>To do</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!todo.trim()) return;
            void save({
              ...file,
              todos: [
                ...file.todos,
                { id: crypto.randomUUID(), text: todo.trim(), done: false, sceneId: null },
              ],
            });
            setTodo("");
          }}
        >
          <input
            aria-label="New to-do"
            placeholder="Something to fix"
            value={todo}
            onChange={(event) => setTodo(event.target.value)}
          />
        </form>
        <ul>
          {[...file.todos]
            .sort((a, b) => Number(a.done) - Number(b.done))
            .map((item) => (
              <li key={item.id} className={item.done ? "done" : undefined}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.done}
                    onChange={(event) =>
                      void save({
                        ...file,
                        todos: file.todos.map((other) =>
                          other.id === item.id ? { ...other, done: event.target.checked } : other,
                        ),
                      })
                    }
                  />
                  <span>{item.text}</span>
                </label>
                <button
                  type="button"
                  className="texty"
                  aria-label={`Remove ${item.text}`}
                  onClick={() =>
                    void save({
                      ...file,
                      todos: file.todos.filter((other) => other.id !== item.id),
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
        </ul>
      </aside>
    </div>
  );
}
