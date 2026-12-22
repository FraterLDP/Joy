import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useState, type ReactNode } from "react";
import { manuscriptOutline, type ManuscriptBook, type ManuscriptScene } from "@/data/outline";
import { planMove } from "@/data/tree";
import type { NodeMeta } from "@/data/types";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

/** The whole book down the page. Open a scene, write its synopsis, or drag it somewhere else. */
export function ManuscriptOutline({
  path,
  nodes,
  onClose,
}: {
  path: string;
  nodes: NodeMeta[];
  onClose: () => void;
}) {
  const [books, setBooks] = useState<ManuscriptBook[] | null>(null);
  const [note, setNote] = useState("");
  const moveNode = useProject((state) => state.moveNode);
  const selectScene = useProject((state) => state.selectScene);
  const editChapter = useProject((state) => state.editChapter);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    let live = true;
    void projectApi()
      .then(async (api) => {
        const [prose, cards] = await Promise.all([api.listProse(path), api.listSceneMeta(path)]);
        if (!live) return;
        setBooks(
          manuscriptOutline(
            nodes,
            cards,
            prose
              .filter((item) => item.kind === "chapter")
              .map((item) => ({ id: item.id, synopsis: item.body })),
          ),
        );
      })
      .catch((error: unknown) => {
        if (live) setNote(`The outline could not be read. ${errorMessage(error)}`);
      });
    return () => {
      live = false;
    };
  }, [path, nodes]);

  async function saveScene(scene: ManuscriptScene, synopsis: string) {
    try {
      const api = await projectApi();
      // Read first: the status and labels may have been changed since the outline was drawn.
      const now = await api.readScene(path, scene.id);
      const next = await api.writeSceneMeta(path, scene.id, synopsis, now.status, now.labels);
      const open = useProject.getState().scene;
      if (open?.id === scene.id) {
        useProject.setState({ scene: { ...open, synopsis: next.synopsis } });
      }
      setNote("");
    } catch (error) {
      setNote(`That synopsis was not saved. ${errorMessage(error)}`);
    }
  }

  async function saveChapter(id: string, synopsis: string) {
    try {
      await (await projectApi()).writeChapterBody(path, id, synopsis);
      setNote("");
    } catch (error) {
      setNote(`That synopsis was not saved. ${errorMessage(error)}`);
    }
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const plan = over ? planMove(nodes, String(active.id), String(over.id)) : null;
    if (plan) void moveNode(String(active.id), plan.parentId, plan.orderedIds);
  }

  if (!books) return <p className="lede">{note || "The outline is loading."}</p>;
  if (books.length === 0) return <p className="lede">This project has no book yet.</p>;
  const ids = books.flatMap((book) =>
    book.chapters.flatMap((chapter) => [chapter.id, ...chapter.scenes.map((scene) => scene.id)]),
  );

  return (
    <div className="book-outline" role="region" aria-label="Manuscript outline" tabIndex={0}>
      {note ? <p role="alert">{note}</p> : null}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {books.map((book) => (
            <section key={book.id} aria-label={book.title}>
              <h1>
                {book.title} <span className="quiet">{count(book.words)}</span>
              </h1>
              {book.chapters.map((chapter) => (
                <section key={chapter.id} aria-label={chapter.title}>
                  <Row id={chapter.id} title={chapter.title} kind="chapter">
                    <h2>
                      <button
                        type="button"
                        className="outline-title"
                        onClick={() => {
                          onClose();
                          void editChapter(chapter.id);
                        }}
                      >
                        {chapter.title}
                      </button>
                      <span className="quiet">{count(chapter.words)}</span>
                    </h2>
                    <Synopsis
                      label={`Synopsis of ${chapter.title}`}
                      value={chapter.synopsis}
                      onSave={(text) => void saveChapter(chapter.id, text)}
                    />
                  </Row>
                  {chapter.scenes.map((scene) => (
                    <Row key={scene.id} id={scene.id} title={scene.title} kind="scene">
                      <h3>
                        <button
                          type="button"
                          className="outline-title"
                          onClick={() => {
                            onClose();
                            void selectScene(scene.id);
                          }}
                        >
                          {scene.title}
                        </button>
                        <span className="quiet">
                          {[count(scene.words), scene.status, scene.labels.join(", ")]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </h3>
                      <Synopsis
                        label={`Synopsis of ${scene.title}`}
                        value={scene.synopsis}
                        onSave={(text) => void saveScene(scene, text)}
                      />
                    </Row>
                  ))}
                </section>
              ))}
            </section>
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}

function count(words: number): string {
  return `${words.toLocaleString()} ${words === 1 ? "word" : "words"}`;
}

function Row({
  id,
  title,
  kind,
  children,
}: {
  id: string;
  title: string;
  kind: "chapter" | "scene";
  children: ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`outline-row is-${kind}${isDragging ? " dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        className="grip"
        type="button"
        aria-label={`Reorder ${title}`}
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <div>{children}</div>
    </div>
  );
}

/** Grows with its text, and saves when the writer leaves it. */
function Synopsis({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(value);
  const [saved, setSaved] = useState(value);
  if (value !== saved) {
    // The outline was read again, for example after a move.
    setSaved(value);
    if (text === saved) setText(value);
  }
  return (
    <textarea
      rows={1}
      aria-label={label}
      placeholder="What happens?"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        if (text.trim() === saved.trim()) return;
        setSaved(text);
        onSave(text);
      }}
    />
  );
}
