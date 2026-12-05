import { TopBar } from "@/components/TopBar";
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useEffect, useMemo, useState } from "react";
import {
  BEAT_TEMPLATES,
  PLOT_COLORS,
  cardsFromTemplate,
  filterCards,
  outlineFromBoard,
  seriesRows,
  type BeatTemplate,
  type PlotBoard,
  type PlotCard,
} from "@/data/plot";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

export function PlotDesk() {
  const opened = useProject((state) => state.opened);
  const path = opened?.path ?? null;
  const [board, setBoard] = useState<PlotBoard | null>(null);
  const [custom, setCustom] = useState<BeatTemplate[]>([]);
  const [bookId, setBookId] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "outline" | "series">("board");
  const [character, setCharacter] = useState("");
  const [place, setPlace] = useState("");
  const [tag, setTag] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [sheetBeats, setSheetBeats] = useState("");
  const nodes = opened?.nodes ?? [];
  const books = nodes.filter((node) => node.kind === "book");
  const activeBook = bookId ?? books[0]?.id ?? null;
  const chapters = nodes
    .filter((node) => node.kind === "chapter" && node.parentId === activeBook)
    .sort((a, b) => a.order - b.order);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    void projectApi().then(async (api) => {
      const [nextBoard, nextTemplates] = await Promise.all([
        api.loadBoard(path),
        api.loadPlotTemplates(path),
      ]);
      if (!cancelled) {
        setBoard(nextBoard);
        setCustom(nextTemplates);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  async function save(next: PlotBoard) {
    if (!path) return;
    setBoard(next);
    await (await projectApi()).writeBoard(path, next);
  }

  const visible = useMemo(
    () => (board ? filterCards(board.cards, { character, place, tag }) : []),
    [board, character, place, tag],
  );
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function onDragEnd(event: DragEndEvent) {
    if (!board || !event.over) return;
    const [plotlineId, chapterKey] = String(event.over.id).split("::");
    const chapterId = chapterKey === "none" ? null : chapterKey;
    const cards = board.cards.map((card) =>
      card.id === String(event.active.id)
        ? { ...card, plotlineId: plotlineId ?? card.plotlineId, chapterId: chapterId ?? null }
        : card,
    );
    void save({ ...board, cards });
  }

  if (!board) return <p className="lede">The board is loading.</p>;
  const templates = [...BEAT_TEMPLATES, ...custom];
  const card = board.cards.find((item) => item.id === selected) ?? null;

  return (
    <section className="plot-desk view">
      <TopBar>
        <div className="segmented" role="group" aria-label="Plot view">
          {(
            [
              ["board", "Board"],
              ["outline", "Outline"],
              ["series", "Series"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="Book"
          value={activeBook ?? ""}
          onChange={(event) => setBookId(event.target.value)}
        >
          {books.map((book) => (
            <option key={book.id} value={book.id}>
              {book.title}
            </option>
          ))}
        </select>
        <span className="spacer" />
      </TopBar>
      <div className="view-body">
        {view === "board" ? (
          <>
            <div className="actions plot-tools">
              <input
                placeholder="Character"
                value={character}
                onChange={(event) => setCharacter(event.target.value)}
              />
              <input
                placeholder="Place"
                value={place}
                onChange={(event) => setPlace(event.target.value)}
              />
              <input
                placeholder="Tag"
                value={tag}
                onChange={(event) => setTag(event.target.value)}
              />
              <select
                aria-label="Beat template"
                defaultValue=""
                onChange={(event) => {
                  const template = templates.find((item) => item.id === event.target.value);
                  if (!template) return;
                  const ids = template.beats.map(() => crypto.randomUUID());
                  const line = board.plotlines[0];
                  if (!line) return;
                  const cards = [
                    ...board.cards,
                    ...cardsFromTemplate(
                      template,
                      line.id,
                      chapters.map((chapter) => chapter.id),
                      ids,
                    ),
                  ];
                  void save({ ...board, cards });
                  event.target.value = "";
                }}
              >
                <option value="">Apply a beat sheet</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="New beat sheet name"
                placeholder="Beat sheet name"
                value={sheetName}
                onChange={(event) => setSheetName(event.target.value)}
              />
              <input
                aria-label="Beats separated by commas"
                placeholder="Beats, separated by commas"
                value={sheetBeats}
                onChange={(event) => setSheetBeats(event.target.value)}
              />
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  const name = sheetName.trim();
                  const beats = sheetBeats
                    .split(",")
                    .map((part) => part.trim())
                    .filter(Boolean)
                    .map((part) => ({ name: part, detail: part }));
                  if (!name || beats.length === 0) return;
                  const template: BeatTemplate = { id: crypto.randomUUID(), name, beats };
                  const next = [...custom, template];
                  setCustom(next);
                  setSheetName("");
                  setSheetBeats("");
                  if (path) void projectApi().then((api) => api.writePlotTemplates(path, next));
                }}
              >
                Save a beat sheet
              </button>
              <button
                className="ghost"
                type="button"
                onClick={() =>
                  void save({
                    ...board,
                    plotlines: [
                      ...board.plotlines,
                      {
                        id: crypto.randomUUID(),
                        name: "Plot line",
                        color:
                          PLOT_COLORS[board.plotlines.length % PLOT_COLORS.length] ?? "#8d4e34",
                      },
                    ],
                  })
                }
              >
                Add a plot line
              </button>
            </div>
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
              <div className="board">
                <div className="board-row board-head">
                  <div />
                  {chapters.map((chapter) => (
                    <div key={chapter.id} className="board-col-title">
                      {chapter.title}
                    </div>
                  ))}
                  <div className="board-col-title">Unplaced</div>
                </div>
                {board.plotlines.map((line) => (
                  <div className="board-row" key={line.id}>
                    <div className="plot-label" style={{ borderColor: line.color }}>
                      {line.name}
                    </div>
                    {[...chapters.map((chapter) => chapter.id), "none"].map((chapterId) => (
                      <BoardCell
                        key={`${line.id}-${chapterId}`}
                        id={`${line.id}::${chapterId}`}
                        cards={visible.filter(
                          (item) =>
                            item.plotlineId === line.id &&
                            (chapterId === "none"
                              ? item.chapterId === null
                              : item.chapterId === chapterId),
                        )}
                        onOpen={setSelected}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </DndContext>
            {card ? (
              <CardEditor
                card={card}
                scenes={nodes.filter(
                  (node) =>
                    node.kind === "scene" &&
                    chapters.some((chapter) => chapter.id === node.parentId),
                )}
                onChange={(next) =>
                  void save({
                    ...board,
                    cards: board.cards.map((item) => (item.id === next.id ? next : item)),
                  })
                }
                onClose={() => setSelected(null)}
              />
            ) : null}
          </>
        ) : null}
        {view === "outline" ? (
          <div className="world-main">
            {outlineFromBoard(
              chapters.map((chapter) => ({ id: chapter.id, title: chapter.title })),
              board,
            ).map((chapter) => (
              <section key={chapter.chapterTitle}>
                <h2>{chapter.chapterTitle}</h2>
                {chapter.items.map((item) => (
                  <p key={`${chapter.chapterTitle}-${item.title}`}>
                    <strong>{item.title}.</strong> {item.plotline}. {item.goal} {item.conflict}
                  </p>
                ))}
              </section>
            ))}
          </div>
        ) : null}
        {view === "series" ? (
          <div className="world-main">
            {seriesRows(
              books.map((book) => ({ id: book.id, title: book.title })),
              nodes
                .filter((node) => node.kind === "chapter")
                .map((node) => ({ id: node.id, parentId: node.parentId })),
              board.cards,
            ).map((row) => (
              <p key={row.bookId}>
                <strong>{row.title}.</strong> {row.chapters}{" "}
                {row.chapters === 1 ? "chapter" : "chapters"}, {row.cards}{" "}
                {row.cards === 1 ? "card" : "cards"}, {row.settled} settled.
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function BoardCell({
  id,
  cards,
  onOpen,
}: {
  id: string;
  cards: PlotCard[];
  onOpen: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={isOver ? "board-cell over" : "board-cell"}>
      {cards.map((card) => (
        <PlotCardView key={card.id} card={card} onOpen={onOpen} />
      ))}
    </div>
  );
}

function PlotCardView({ card, onOpen }: { card: PlotCard; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: card.id,
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      className="plot-card"
      style={{
        borderColor: card.color,
        transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
        opacity: isDragging ? 0.6 : 1,
      }}
      {...listeners}
      {...attributes}
      onClick={() => onOpen(card.id)}
    >
      <strong>{card.title}</strong>
      <span className="quiet">{card.pov || card.status}</span>
    </button>
  );
}

function CardEditor({
  card,
  scenes,
  onChange,
  onClose,
}: {
  card: PlotCard;
  scenes: { id: string; title: string }[];
  onChange: (card: PlotCard) => void;
  onClose: () => void;
}) {
  return (
    <form className="note-card card-editor" onSubmit={(event) => event.preventDefault()}>
      <header className="page-head">
        <strong>{card.title}</strong>
        <button className="texty" type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <label className="field">
        <span>Title</span>
        <input
          value={card.title}
          onChange={(event) => onChange({ ...card, title: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Point of view</span>
        <input
          value={card.pov}
          onChange={(event) => onChange({ ...card, pov: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Goal</span>
        <input
          value={card.goal}
          onChange={(event) => onChange({ ...card, goal: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Conflict</span>
        <input
          value={card.conflict}
          onChange={(event) => onChange({ ...card, conflict: event.target.value })}
        />
      </label>
      <label className="field">
        <span>Status</span>
        <select
          value={card.status}
          onChange={(event) =>
            onChange({ ...card, status: event.target.value as PlotCard["status"] })
          }
        >
          <option value="not-started">Not started</option>
          <option value="on-the-page">On the page</option>
          <option value="settled">Settled</option>
        </select>
      </label>
      <label className="field">
        <span>Tags</span>
        <input
          value={card.tags.join(", ")}
          onChange={(event) =>
            onChange({
              ...card,
              tags: event.target.value
                .split(",")
                .map((part) => part.trim())
                .filter(Boolean),
            })
          }
        />
      </label>
      <label className="field">
        <span>Scene</span>
        <select
          value={card.sceneId ?? ""}
          onChange={(event) => onChange({ ...card, sceneId: event.target.value || null })}
        >
          <option value="">None</option>
          {scenes.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.title}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Color</span>
        <select
          value={card.color}
          onChange={(event) => onChange({ ...card, color: event.target.value })}
        >
          {PLOT_COLORS.map((color) => (
            <option key={color} value={color}>
              {color}
            </option>
          ))}
        </select>
      </label>
      <button
        className="ghost"
        type="button"
        onClick={() => onChange({ ...card, custom: [...card.custom, { key: "Note", value: "" }] })}
      >
        Custom field
      </button>
      {card.custom.map((field, index) => (
        <input
          key={`${card.id}-${index}`}
          value={field.value}
          aria-label={field.key}
          onChange={(event) =>
            onChange({
              ...card,
              custom: card.custom.map((item, itemIndex) =>
                itemIndex === index ? { ...item, value: event.target.value } : item,
              ),
            })
          }
        />
      ))}
    </form>
  );
}
