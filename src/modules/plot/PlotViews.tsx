import {
  PLOT_STATUSES,
  inStoryOrder,
  type CardPlace,
  type PlotBoard,
  type PlotCard,
} from "@/data/plot";
import { PlotCardView } from "./PlotCardView";
import { PlotDrag, PlotPlace } from "./PlotDrag";
import { PlotLineLabel } from "./PlotLineLabel";

export type BoardGroup = "chapter" | "status" | "plotline";

export interface PlotViewProps {
  board: PlotBoard;
  /** This book's cards, after the search. */
  cards: PlotCard[];
  chapters: { id: string; title: string }[];
  selected: string | null;
  onOpen: (id: string) => void;
  onAdd: (place: CardPlace) => void;
  onPlace: (id: string, place: CardPlace, beforeId: string | null) => void;
}

const UNPLACED = { id: null, title: "Unplaced" };

/** The story from left to right: a column for each chapter, a row for each plot line. */
export function PlotTimeline({
  onSave,
  lineId,
  ...props
}: PlotViewProps & { lineId: string; onSave: (board: PlotBoard) => void }) {
  const { board, cards, chapters, selected, onOpen, onAdd, onPlace } = props;
  const columns = [UNPLACED, ...chapters];
  const ordered = [...cards].sort((a, b) => a.order - b.order);
  return (
    <PlotDrag
      cards={cards}
      plotlines={board.plotlines}
      placeOf={(card) => ({ plotlineId: card.plotlineId, chapterId: card.chapterId })}
      onPlace={onPlace}
    >
      <div className="timeline" role="region" aria-label="Timeline" tabIndex={0}>
        <div
          className="timeline-grid"
          style={{ gridTemplateColumns: `150px repeat(${columns.length}, 210px)` }}
        >
          <div className="timeline-corner" />
          {columns.map((column) => (
            <div key={column.id ?? "none"} className="timeline-chapter" title={column.title}>
              {column.title}
            </div>
          ))}
          {board.plotlines
            .filter((line) => !lineId || line.id === lineId)
            .map((line) => (
              <div className="timeline-row" key={line.id}>
                <PlotLineLabel line={line} board={board} onSave={onSave} />
                {columns.map((column) => (
                  <PlotPlace
                    key={column.id ?? "none"}
                    id={`${line.id}::${column.id ?? "none"}`}
                    place={{ plotlineId: line.id, chapterId: column.id }}
                    label={`${line.name}, ${column.title}`}
                    className="timeline-cell"
                    onAdd={() => onAdd({ plotlineId: line.id, chapterId: column.id })}
                  >
                    {ordered
                      .filter((card) => card.plotlineId === line.id && card.chapterId === column.id)
                      .map((card) => (
                        <PlotCardView
                          key={card.id}
                          card={card}
                          plotlines={board.plotlines}
                          selected={selected === card.id}
                          onOpen={onOpen}
                        />
                      ))}
                  </PlotPlace>
                ))}
              </div>
            ))}
        </div>
      </div>
    </PlotDrag>
  );
}

interface Group {
  id: string;
  title: string;
  place: CardPlace;
  color?: string;
}

function groupsFor(
  by: BoardGroup,
  board: PlotBoard,
  chapters: { id: string; title: string }[],
): Group[] {
  if (by === "status")
    return PLOT_STATUSES.map((item) => ({
      id: item.id,
      title: item.label,
      place: { status: item.id },
    }));
  if (by === "plotline")
    return board.plotlines.map((line) => ({
      id: line.id,
      title: line.name,
      place: { plotlineId: line.id },
      color: line.color,
    }));
  return [UNPLACED, ...chapters].map((chapter) => ({
    id: chapter.id ?? "none",
    title: chapter.title,
    place: { chapterId: chapter.id },
  }));
}

function placeOf(by: BoardGroup, card: PlotCard): CardPlace {
  if (by === "status") return { status: card.status };
  if (by === "plotline") return { plotlineId: card.plotlineId };
  return { chapterId: card.chapterId };
}

function inGroup(group: Group, card: PlotCard): boolean {
  return Object.entries(group.place).every(
    ([key, value]) => card[key as keyof CardPlace] === value,
  );
}

/** Columns that scroll down, grouped by chapter, status or plot line. */
export function PlotColumns({ by, ...props }: PlotViewProps & { by: BoardGroup }) {
  const { board, cards, chapters, selected, onOpen, onAdd, onPlace } = props;
  const ordered = inStoryOrder(
    cards,
    chapters.map((chapter) => chapter.id),
  );
  return (
    <PlotDrag
      cards={cards}
      plotlines={board.plotlines}
      placeOf={(card) => placeOf(by, card)}
      onPlace={onPlace}
    >
      <div className="plot-columns" role="region" aria-label="Board" tabIndex={0}>
        {groupsFor(by, board, chapters).map((group) => {
          const mine = ordered.filter((card) => inGroup(group, card));
          return (
            <section key={group.id} className="plot-column" aria-label={group.title}>
              <h2 title={group.title}>
                {group.color ? (
                  <span className="plot-dot" style={{ background: group.color }} />
                ) : null}
                <span>{group.title}</span>
                <span className="quiet">{mine.length}</span>
              </h2>
              <PlotPlace
                id={group.id}
                place={group.place}
                label={group.title}
                className="plot-column-body"
                onAdd={() => onAdd(group.place)}
              >
                {mine.map((card) => (
                  <PlotCardView
                    key={card.id}
                    card={card}
                    plotlines={board.plotlines}
                    showLine={by !== "plotline"}
                    selected={selected === card.id}
                    onOpen={onOpen}
                  />
                ))}
              </PlotPlace>
            </section>
          );
        })}
      </div>
    </PlotDrag>
  );
}

/** The whole story down the page, chapter by chapter. */
export function PlotOutline(props: PlotViewProps) {
  const { board, cards, chapters, selected, onOpen, onAdd, onPlace } = props;
  const ordered = [...cards].sort((a, b) => a.order - b.order);
  const unplaced = cards.some((card) => card.chapterId === null) || chapters.length === 0;
  return (
    <PlotDrag
      cards={cards}
      plotlines={board.plotlines}
      placeOf={(card) => ({ chapterId: card.chapterId })}
      onPlace={onPlace}
    >
      <div className="plot-outline" role="region" aria-label="Outline" tabIndex={0}>
        {[...chapters, ...(unplaced ? [UNPLACED] : [])].map((chapter) => (
          <section key={chapter.id ?? "none"} aria-label={chapter.title}>
            <h2>{chapter.title}</h2>
            <PlotPlace
              id={chapter.id ?? "none"}
              place={{ chapterId: chapter.id }}
              label={chapter.title}
              className="plot-outline-body"
              onAdd={() => onAdd({ chapterId: chapter.id })}
            >
              {ordered
                .filter((card) => card.chapterId === chapter.id)
                .map((card) => (
                  <PlotCardView
                    key={card.id}
                    card={card}
                    plotlines={board.plotlines}
                    showLine
                    wide
                    selected={selected === card.id}
                    onOpen={onOpen}
                  />
                ))}
            </PlotPlace>
          </section>
        ))}
      </div>
    </PlotDrag>
  );
}
