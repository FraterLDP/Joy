export interface DragPoint {
  id: string;
  x: number;
  y: number;
}

/**
 * Positions to draw after the desk redraws.
 * A node that is still being dragged keeps the place under the pointer.
 * Everything else takes the saved place.
 */
export function positionsDuringDrag(
  saved: DragPoint[],
  live: DragPoint[],
  dragging: ReadonlySet<string>,
): DragPoint[] {
  const liveById = new Map(live.map((node) => [node.id, node]));
  return saved.map((node) => {
    const current = liveById.get(node.id);
    if (dragging.has(node.id) && current) return { id: node.id, x: current.x, y: current.y };
    return { id: node.id, x: node.x, y: node.y };
  });
}
