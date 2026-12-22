import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { CSSProperties } from "react";
import { cardColor, statusLabel, type PlotCard, type Plotline } from "@/data/plot";

/** What a card shows, the same in every view. */
export function CardFace({
  card,
  plotlines,
  showLine = false,
}: {
  card: PlotCard;
  plotlines: Plotline[];
  showLine?: boolean;
}) {
  const line = plotlines.find((item) => item.id === card.plotlineId);
  const facts = [
    showLine ? line?.name : "",
    card.pov,
    card.status === "not-started" ? "" : statusLabel(card.status),
  ].filter(Boolean);
  return (
    <>
      <strong>{card.title || "Untitled card"}</strong>
      {card.goal ? <span className="plot-card-goal">{card.goal}</span> : null}
      {facts.length ? <span className="plot-card-facts">{facts.join(" · ")}</span> : null}
    </>
  );
}

export function colorVar(card: PlotCard, plotlines: Plotline[]): CSSProperties {
  return { "--card": cardColor(card, plotlines) } as CSSProperties;
}

/** A card that can be dragged, and dropped on to land just before it. */
export function PlotCardView({
  card,
  plotlines,
  showLine,
  selected,
  wide = false,
  onOpen,
}: {
  card: PlotCard;
  plotlines: Plotline[];
  showLine?: boolean;
  selected: boolean;
  wide?: boolean;
  onOpen: (id: string) => void;
}) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: card.id });
  const { setNodeRef: setDropRef, isOver, active } = useDroppable({ id: `card::${card.id}` });
  const landing = isOver && active?.id !== card.id;
  return (
    <div
      ref={setDropRef}
      className={`plot-slot${landing ? " landing" : ""}${isDragging ? " lifted" : ""}`}
    >
      <button
        type="button"
        ref={setNodeRef}
        className={wide ? "plot-card wide" : "plot-card"}
        data-card={card.id}
        aria-pressed={selected}
        style={colorVar(card, plotlines)}
        {...listeners}
        onClick={() => onOpen(card.id)}
      >
        <CardFace card={card} plotlines={plotlines} showLine={showLine} />
      </button>
    </div>
  );
}
