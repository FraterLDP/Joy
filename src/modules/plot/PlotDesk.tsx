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
import { useEffect, useMemo, useRef, useState } from "react";
import { aiAvailable } from "@joy/ai";
import { usePopover } from "@/components/usePopover";
import { PopoverPanel } from "@/components/Popover";
import {
  BEAT_TEMPLATES,
  PLOT_COLORS,
  addCard,
  addPlotline,
  blankCard,
  cardsFromTemplate,
  plotlineForBeats,
  filterCards,
  moveCard,
  outlineFromBoard,
  plotlineHeir,
  removeCard,
  removePlotline,
  seriesRows,
  updatePlotline,
  type BeatTemplate,
  type PlotBoard,
  type PlotCard,
  type Plotline,
} from "@/data/plot";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { PlotFillPanel, PlotFillButton } from "./PlotFill";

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
  const [fresh, setFresh] = useState<string | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [sheetBeats, setSheetBeats] = useState("");
  const [beatLineId, setBeatLineId] = useState("");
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
    if (!plotlineId) return;
    const chapterId = !chapterKey || chapterKey === "none" ? null : chapterKey;
    const next = moveCard(board, String(event.active.id), plotlineId, chapterId);
    if (next !== board) void save(next);
  }

  function newCard(plotlineId: string, chapterId: string | null) {
    if (!board) return;
    const card = blankCard(board, plotlineId, chapterId, crypto.randomUUID());
    void save(addCard(board, card));
    setFresh(card.id);
    setSelected(card.id);
  }

  if (!board) return <p className="lede">The board is loading.</p>;
  const templates = [...BEAT_TEMPLATES, ...custom];
  const card = board.cards.find((item) => item.id === selected) ?? null;
  const showAi = aiAvailable();
  const activeTitle = books.find((book) => book.id === activeBook)?.title ?? "";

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
                aria-label="Plot line for the beat sheet"
                value={
                  board.plotlines.some((line) => line.id === beatLineId)
                    ? beatLineId
                    : (board.plotlines[0]?.id ?? "")
                }
                onChange={(event) => setBeatLineId(event.target.value)}
              >
                {board.plotlines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Beat template"
                defaultValue=""
                onChange={(event) => {
                  const template = templates.find((item) => item.id === event.target.value);
                  if (!template) return;
                  const lineId = plotlineForBeats(board.plotlines, beatLineId);
                  if (!lineId) return;
                  const ids = template.beats.map(() => crypto.randomUUID());
                  const cards = [
                    ...board.cards,
                    ...cardsFromTemplate(
                      template,
                      lineId,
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
                onClick={() => void save(addPlotline(board, crypto.randomUUID()))}
              >
                Add a plot line
              </button>
              {showAi && activeBook ? (
                <PlotFillButton bookId={activeBook} plotlines={board.plotlines} />
              ) : null}
            </div>
            {!board.cards.some(
              (item) =>
                item.chapterId === null ||
                chapters.some((chapter) => chapter.id === item.chapterId),
            ) ? (
              <p className="quiet plot-hint" role="note">
                {chapters.length === 0
                  ? "This book has no chapters yet, so cards go in Unplaced. "
                  : ""}
                Click + in any square to add a card there, or apply a beat sheet to lay out the
                beats of a story shape.
                {showAi
                  ? " Draft cards from chapters reads the book and suggests cards for you to accept."
                  : ""}
              </p>
            ) : null}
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
                    <PlotLineLabel line={line} board={board} onSave={(next) => void save(next)} />
                    {[
                      ...chapters.map((chapter) => ({ id: chapter.id, title: chapter.title })),
                      { id: "none", title: "Unplaced" },
                    ].map((column) => (
                      <BoardCell
                        key={`${line.id}-${column.id}`}
                        id={`${line.id}::${column.id}`}
                        label={`${line.name}, ${column.title}`}
                        cards={visible
                          .filter(
                            (item) =>
                              item.plotlineId === line.id &&
                              (column.id === "none"
                                ? item.chapterId === null
                                : item.chapterId === column.id),
                          )
                          .sort((a, b) => a.order - b.order)}
                        onOpen={setSelected}
                        onAdd={() => newCard(line.id, column.id === "none" ? null : column.id)}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </DndContext>
            {card ? (
              <CardEditor
                key={card.id}
                card={card}
                fresh={fresh === card.id}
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
                onDelete={() => {
                  void save(removeCard(board, card.id));
                  setSelected(null);
                }}
                onClose={() => {
                  setSelected(null);
                  setFresh(null);
                }}
              />
            ) : null}
            {showAi ? (
              <PlotFillPanel board={board} bookTitle={activeTitle} onSave={(next) => save(next)} />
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
  label,
  cards,
  onOpen,
  onAdd,
}: {
  id: string;
  label: string;
  cards: PlotCard[];
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={isOver ? "board-cell over" : "board-cell"}>
      {cards.map((card) => (
        <PlotCardView key={card.id} card={card} onOpen={onOpen} />
      ))}
      <button
        className="cell-add"
        type="button"
        aria-label={`Add a card to ${label}`}
        title="Add a card"
        onClick={onAdd}
      >
        +
      </button>
    </div>
  );
}

function PlotLineLabel({
  line,
  board,
  onSave,
}: {
  line: Plotline;
  board: PlotBoard;
  onSave: (board: PlotBoard) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(line.name);
  const [confirming, setConfirming] = useState(false);
  const { open, setOpen, anchor, trigger } = usePopover();
  const count = board.cards.filter((card) => card.plotlineId === line.id).length;
  const heir = plotlineHeir(board, line.id);
  const menuId = `plotline-menu-${line.id}`;

  function finish(commit: boolean) {
    setEditing(false);
    if (commit && name.trim() && name.trim() !== line.name) {
      onSave(updatePlotline(board, line.id, { name }));
    } else setName(line.name);
  }

  return (
    <div className="plot-label" style={{ borderColor: line.color }}>
      {editing ? (
        <input
          className="plot-label-input"
          aria-label="Plot line name"
          value={name}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            if (event.key === "Escape") finish(false);
          }}
        />
      ) : (
        <button
          className="plot-label-name"
          type="button"
          title="Click to rename"
          aria-label={`Rename plot line ${line.name}`}
          onClick={() => {
            setName(line.name);
            setEditing(true);
          }}
        >
          {line.name}
        </button>
      )}
      <div className="pop-anchor" ref={anchor}>
        <button
          ref={trigger}
          className="icon-button plot-label-more"
          type="button"
          aria-label={`Plot line options for ${line.name}`}
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => {
            setConfirming(false);
            setOpen(!open);
          }}
        >
          ⋯
        </button>
        {open ? (
          <PopoverPanel id={menuId} label={`${line.name} options`} className="left padded">
            <button
              className="menu-item"
              type="button"
              onClick={() => {
                setOpen(false);
                setName(line.name);
                setEditing(true);
              }}
            >
              Rename
            </button>
            <div className="plot-swatches" role="group" aria-label="Plot line color">
              {PLOT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className="plot-swatch"
                  style={{ background: color }}
                  aria-label={`Color ${color}`}
                  aria-pressed={line.color === color}
                  onClick={() => onSave(updatePlotline(board, line.id, { color }))}
                />
              ))}
            </div>
            <div className="menu-sep" />
            {!heir ? (
              <p className="quiet">The board needs at least one plot line.</p>
            ) : confirming ? (
              <div className="plot-confirm">
                <p>
                  Delete {line.name}? Its {count} {count === 1 ? "card moves" : "cards move"} to{" "}
                  {heir.name}, in the same chapters.
                </p>
                <div className="actions">
                  <button
                    className="primary danger"
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSave(removePlotline(board, line.id));
                    }}
                  >
                    Delete plot line
                  </button>
                  <button className="ghost" type="button" onClick={() => setConfirming(false)}>
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <button
                className="menu-item"
                type="button"
                onClick={() => {
                  if (count > 0) {
                    setConfirming(true);
                    return;
                  }
                  setOpen(false);
                  onSave(removePlotline(board, line.id));
                }}
              >
                Delete plot line
              </button>
            )}
          </PopoverPanel>
        ) : null}
      </div>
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
  fresh,
  scenes,
  onChange,
  onDelete,
  onClose,
}: {
  card: PlotCard;
  fresh: boolean;
  scenes: { id: string; title: string }[];
  onChange: (card: PlotCard) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!fresh) return;
    title.current?.focus();
    title.current?.select();
  }, [fresh]);
  return (
    <form
      className="note-card card-editor"
      aria-label="Plot card"
      onSubmit={(event) => event.preventDefault()}
    >
      <header className="page-head">
        <strong>{card.title}</strong>
        <div className="actions">
          {confirming ? (
            <span className="plot-confirm inline" role="group" aria-label="Confirm delete">
              <span>Delete this card?</span>
              <button className="primary danger" type="button" onClick={onDelete}>
                Delete
              </button>
              <button className="ghost" type="button" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </span>
          ) : (
            <button className="texty" type="button" onClick={() => setConfirming(true)}>
              Delete card
            </button>
          )}
          <button className="texty" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </header>
      <label className="field">
        <span>Title</span>
        <input
          ref={title}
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
