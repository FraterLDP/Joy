import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
} from "@dnd-kit/core";
import { useState, type ReactNode } from "react";
import type { CardPlace, PlotCard, Plotline } from "@/data/plot";
import { CardFace, colorVar } from "./PlotCardView";

/** The card under the pointer wins over the column that holds it. */
const nearestCard: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const card = hits.find((hit) => String(hit.id).startsWith("card::"));
  return card ? [card] : hits;
};

/**
 * Drag cards between places. A place is a cell or column, and its data says what a card
 * becomes there. The keyboard way to do the same is in the card's own panel.
 */
export function PlotDrag({
  cards,
  plotlines,
  placeOf,
  onPlace,
  children,
}: {
  cards: PlotCard[];
  plotlines: Plotline[];
  placeOf: (card: PlotCard) => CardPlace;
  onPlace: (id: string, place: CardPlace, beforeId: string | null) => void;
  children: ReactNode;
}) {
  const [lifted, setLifted] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const card = cards.find((item) => item.id === lifted);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={nearestCard}
      onDragStart={(event) => setLifted(String(event.active.id))}
      onDragCancel={() => setLifted(null)}
      onDragEnd={(event) => {
        setLifted(null);
        const id = String(event.active.id);
        const over = event.over;
        if (!over) return;
        const target = String(over.id);
        if (target.startsWith("card::")) {
          const before = cards.find((item) => item.id === target.slice(6));
          if (before && before.id !== id) onPlace(id, placeOf(before), before.id);
          return;
        }
        onPlace(id, (over.data.current as { place: CardPlace }).place, null);
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>
        {card ? (
          <div className="plot-card overlay" style={colorVar(card, plotlines)}>
            <CardFace card={card} plotlines={plotlines} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/** Somewhere cards can be dropped, with a button that adds one here. */
export function PlotPlace({
  id,
  place,
  label,
  className,
  onAdd,
  children,
}: {
  id: string;
  place: CardPlace;
  label: string;
  className: string;
  onAdd: () => void;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `place::${id}`, data: { place } });
  return (
    <div ref={setNodeRef} className={isOver ? `${className} over` : className}>
      {children}
      <button
        className="cell-add"
        type="button"
        aria-label={`Add a card to ${label}`}
        onClick={onAdd}
      >
        + Add a card
      </button>
    </div>
  );
}
