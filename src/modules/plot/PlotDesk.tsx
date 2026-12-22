import { useCallback, useEffect, useMemo, useState } from "react";
import { TopBar } from "@/components/TopBar";
import {
  addCard,
  addPlotline,
  blankCard,
  cardsFromTemplate,
  cardsInBook,
  filterCards,
  linkCards,
  placeCard,
  seriesRows,
  type CardPlace,
  type PlotBoard,
} from "@/data/plot";
import { tidied, type Point } from "@/data/plotMap";
import { useAiOn } from "@/state/aiOn";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { BeatSheets } from "./BeatSheets";
import { CardPanel } from "./CardPanel";
import { PlotFillButton, PlotFillPanel } from "./PlotFill";
import { PlotMap } from "./PlotMap";
import { PlotColumns, PlotOutline, PlotTimeline, type BoardGroup } from "./PlotViews";
import { usePlotBoard } from "./usePlotBoard";
import "./plot.css";

type View = "timeline" | "board" | "map" | "outline" | "series";

const VIEWS: { id: View; label: string; about: string }[] = [
  {
    id: "timeline",
    label: "Timeline",
    about: "Chapters from left to right, a row for each plot line",
  },
  { id: "board", label: "Board", about: "Cards in columns" },
  { id: "map", label: "Mind map", about: "Cards anywhere you like, joined by lines" },
  { id: "outline", label: "Outline", about: "The story down the page" },
  { id: "series", label: "Series", about: "Every book at a glance" },
];
const VIEW_KEY = "joy-plot-view";
const GROUP_KEY = "joy-plot-group";

function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest("input, textarea, select"));
}

export function PlotDesk() {
  const aiOn = useAiOn();
  const opened = useProject((state) => state.opened);
  const path = opened?.path ?? null;
  const { board, sheets, error, change, undo, canUndo, saveSheet } = usePlotBoard(path);
  const [bookId, setBookId] = useState<string | null>(null);
  const [saved, setSaved] = useState<View>(
    () => VIEWS.find((item) => item.id === localStorage.getItem(VIEW_KEY))?.id ?? "timeline",
  );
  const [group, setGroup] = useState<BoardGroup>(() => {
    const kept = localStorage.getItem(GROUP_KEY);
    return kept === "status" || kept === "plotline" ? kept : "chapter";
  });
  const [search, setSearch] = useState("");
  const [lineId, setLineId] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);

  const nodes = useMemo(() => opened?.nodes ?? [], [opened?.nodes]);
  const books = useMemo(
    () => nodes.filter((node) => node.kind === "book").sort((a, b) => a.order - b.order),
    [nodes],
  );
  const book = books.find((item) => item.id === bookId) ?? books[0] ?? null;
  const chapters = useMemo(
    () =>
      nodes
        .filter((node) => node.kind === "chapter" && node.parentId === book?.id)
        .sort((a, b) => a.order - b.order),
    [nodes, book?.id],
  );
  const scenes = useMemo(
    () =>
      chapters.flatMap((chapter) =>
        nodes
          .filter((node) => node.kind === "scene" && node.parentId === chapter.id)
          .sort((a, b) => a.order - b.order)
          .map((scene) => ({ id: scene.id, title: scene.title, chapterId: scene.parentId })),
      ),
    [chapters, nodes],
  );
  const cards = useMemo(
    () =>
      board
        ? cardsInBook(
            board.cards,
            chapters.map((chapter) => chapter.id),
          )
        : [],
    [board, chapters],
  );
  const plotlineId = board?.plotlines.some((line) => line.id === lineId) ? lineId : "";
  const found = useMemo(
    () => filterCards(cards, { text: search, plotlineId }),
    [cards, search, plotlineId],
  );
  const shown = useMemo(() => new Set(found.map((card) => card.id)), [found]);

  const open = useCallback((id: string) => {
    setFresh(null);
    setSelected(id);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || event.shiftKey || !(event.ctrlKey || event.metaKey))
        return;
      if (typing(event.target)) return;
      event.preventDefault();
      undo();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [undo]);

  // The card's panel takes room, so bring the card back into view beside it.
  useEffect(() => {
    if (!selected) return;
    document
      .querySelector(`.plot-slot [data-card="${selected}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected, saved]);

  if (!board) return <p className="lede">{error || "Opening the plot…"}</p>;

  const views = VIEWS.filter((item) => item.id !== "series" || books.length > 1);
  const view = views.some((item) => item.id === saved) ? saved : "timeline";
  const card = cards.find((item) => item.id === selected) ?? null;

  function show(next: View) {
    setSaved(next);
    localStorage.setItem(VIEW_KEY, next);
  }

  function add(place: CardPlace, onto: PlotBoard = board!, at?: Point, from?: string | null) {
    const parent = from ? onto.cards.find((item) => item.id === from) : undefined;
    const line =
      place.plotlineId ??
      parent?.plotlineId ??
      (onto.plotlines.find((item) => item.id === from)?.id || plotlineId || onto.plotlines[0]?.id);
    if (!line) return;
    const made = {
      ...blankCard(onto, line, place.chapterId ?? null, crypto.randomUUID()),
      ...(place.status ? { status: place.status } : {}),
      ...(at ? { x: Math.round(at.x), y: Math.round(at.y) } : {}),
    };
    let next = addCard(onto, made);
    if (parent) next = linkCards(next, parent.id, made.id, crypto.randomUUID());
    // A search would hide the new card the moment it appears.
    setSearch("");
    if (plotlineId && plotlineId !== line) setLineId("");
    void change(next);
    setFresh(made.id);
    setSelected(made.id);
  }

  function join(from: string, to: string) {
    const isLine = (id: string) => board!.plotlines.some((line) => line.id === id);
    if (isLine(from) && isLine(to)) return;
    if (isLine(from)) void change(placeCard(board!, to, { plotlineId: from }, null));
    else if (isLine(to)) void change(placeCard(board!, from, { plotlineId: to }, null));
    else void change(linkCards(board!, from, to, crypto.randomUUID()));
  }

  const shared = {
    board,
    cards: found,
    chapters,
    selected,
    onOpen: open,
    onAdd: (place: CardPlace) => add(place),
    onPlace: (id: string, place: CardPlace, before: string | null) =>
      void change(placeCard(board, id, place, before)),
  };

  return (
    <section className="plot-desk view">
      <TopBar>
        <div className="segmented" role="group" aria-label="Plot view">
          {views.map((item) => (
            <button
              key={item.id}
              type="button"
              title={item.about}
              aria-pressed={view === item.id}
              onClick={() => show(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {books.length > 1 && view !== "series" ? (
          <select
            aria-label="Book"
            value={book?.id ?? ""}
            onChange={(event) => {
              setBookId(event.target.value);
              setSelected(null);
            }}
          >
            {books.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        ) : null}
        <span className="spacer" />
      </TopBar>
      {view !== "series" ? (
        <div className="plot-tools" role="toolbar" aria-label="Plot tools">
          <button className="primary" type="button" onClick={() => add({})}>
            New card
          </button>
          <button
            className="ghost"
            type="button"
            onClick={() => void change(addPlotline(board, crypto.randomUUID()))}
          >
            Add a plot line
          </button>
          <BeatSheets
            custom={sheets}
            plotlines={board.plotlines}
            onSaveSheet={(template) => void saveSheet(template)}
            onApply={(template, line) =>
              void change({
                ...board,
                cards: [
                  ...board.cards,
                  ...cardsFromTemplate(
                    template,
                    line,
                    chapters.map((chapter) => chapter.id),
                    template.beats.map(() => crypto.randomUUID()),
                    board.cards.reduce((max, item) => Math.max(max, item.order + 1), 0),
                  ),
                ],
              })
            }
          />
          {aiOn && book ? <PlotFillButton bookId={book.id} plotlines={board.plotlines} /> : null}
          <button className="ghost" type="button" disabled={!canUndo} onClick={undo}>
            Undo
          </button>
          <span className="spacer" />
          {view === "board" ? (
            <select
              aria-label="Columns"
              value={group}
              onChange={(event) => {
                setGroup(event.target.value as BoardGroup);
                localStorage.setItem(GROUP_KEY, event.target.value);
              }}
            >
              <option value="chapter">Columns by chapter</option>
              <option value="status">Columns by status</option>
              <option value="plotline">Columns by plot line</option>
            </select>
          ) : null}
          {view === "map" ? (
            <button
              className="ghost"
              type="button"
              title="Lay the map out again. Undo puts it back."
              onClick={() =>
                void change(
                  tidied(
                    board,
                    cards.map((item) => item.id),
                  ),
                )
              }
            >
              Tidy up
            </button>
          ) : null}
          {board.plotlines.length > 1 ? (
            <select
              aria-label="Show plot line"
              value={plotlineId}
              onChange={(event) => setLineId(event.target.value)}
            >
              <option value="">All plot lines</option>
              {board.plotlines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.name}
                </option>
              ))}
            </select>
          ) : null}
          <input
            type="search"
            aria-label="Find cards"
            placeholder="Find cards"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      ) : null}
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      {view !== "series" && cards.length === 0 ? (
        <p className="plot-hint" role="note">
          Each card is something that happens in the story. Add one, or start from a beat sheet. The
          views above show the same cards in different ways.
        </p>
      ) : null}
      {view !== "series" && cards.length > 0 && found.length === 0 ? (
        <p className="plot-hint" role="status">
          No cards match.
        </p>
      ) : null}
      {aiOn && view !== "series" ? (
        <PlotFillPanel
          board={board}
          bookTitle={book?.title ?? ""}
          onSave={(next) => change(next)}
        />
      ) : null}
      <div className="plot-body">
        <div className="plot-view">
          {view === "timeline" ? (
            <PlotTimeline {...shared} lineId={plotlineId} onSave={(next) => void change(next)} />
          ) : null}
          {view === "board" ? <PlotColumns {...shared} by={group} /> : null}
          {view === "outline" ? <PlotOutline {...shared} /> : null}
          {view === "map" ? (
            <PlotMap
              key={book?.id ?? "none"}
              board={board}
              cards={cards}
              shown={shown}
              selected={selected}
              onOpen={open}
              onSave={(next) => void change(next)}
              onAdd={(next, at, from) => add({}, next, at, from)}
              onJoin={join}
              onUnlink={(id) =>
                void change({
                  ...board,
                  links: (board.links ?? []).filter((link) => link.id !== id),
                })
              }
            />
          ) : null}
          {view === "series" ? (
            <div className="plot-series">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Book</th>
                    <th scope="col">Chapters</th>
                    <th scope="col">Cards</th>
                    <th scope="col">Done</th>
                  </tr>
                </thead>
                <tbody>
                  {seriesRows(
                    books,
                    nodes.filter((node) => node.kind === "chapter"),
                    board.cards,
                  ).map((row) => (
                    <tr key={row.bookId}>
                      <th scope="row">
                        <button
                          className="texty"
                          type="button"
                          onClick={() => {
                            setBookId(row.bookId);
                            show("timeline");
                          }}
                        >
                          {row.title}
                        </button>
                      </th>
                      <td>{row.chapters}</td>
                      <td>{row.cards}</td>
                      <td>{row.settled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
        {card && view !== "series" ? (
          <CardPanel
            key={card.id}
            board={board}
            card={card}
            cards={cards}
            fresh={fresh === card.id}
            chapters={chapters}
            scenes={scenes}
            onChange={(next, step) => void change(next, step ? `${card.id}-${step}` : undefined)}
            onOpenScene={(id) => {
              void useProject.getState().selectScene(id);
              useUi.getState().setSection("composition");
            }}
            onClose={() => {
              setSelected(null);
              setFresh(null);
              document.querySelector<HTMLElement>(`[data-card="${card.id}"]`)?.focus();
            }}
          />
        ) : null}
      </div>
    </section>
  );
}
