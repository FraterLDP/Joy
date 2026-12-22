import type { PlotBoard, PlotCard } from "./plot";

export interface Point {
  x: number;
  y: number;
}

const WIDTH = 200;
const HEIGHT = 96;

const RING_X = 290;
const RING_Y = 200;
const NEXT_X = 230;
const NEXT_Y = 140;
const roomIn = (ring: number) => 8 + ring * 6;

/** Places around a plot line's name, nearest first, in widening rings. The last ring spreads out. */
function ringPoint(slot: number, total: number): Point {
  let ring = 0;
  let before = 0;
  while (slot - before >= roomIn(ring)) before += roomIn(ring++);
  const left = total - before;
  const count = left > 0 && left < roomIn(ring) && slot < total ? left : roomIn(ring);
  // Every other ring turns half a step, so its lines pass between the bubbles inside it.
  const angle = ((slot - before + (ring % 2) / 2) / count) * Math.PI * 2 - Math.PI / 2;
  return {
    x: Math.round(Math.cos(angle) * (RING_X + ring * NEXT_X)),
    y: Math.round(Math.sin(angle) * (RING_Y + ring * NEXT_Y)),
  };
}

function ringsFor(count: number): number {
  let ring = 0;
  let left = count;
  while (left > roomIn(ring)) left -= roomIn(ring++);
  return ring;
}

/**
 * Where everything sits on the mind map, as center points. Saved places are kept. Anything
 * without one goes in the first free place around its plot line, so nothing lands on top of
 * something the writer arranged.
 */
export function mapLayout(board: PlotBoard, cards: PlotCard[]): Map<string, Point> {
  const at = new Map<string, Point>();
  const taken: Point[] = [];
  const put = (id: string, point: Point) => {
    at.set(id, point);
    taken.push(point);
  };
  const free = (point: Point) =>
    taken.every(
      (other) => Math.abs(other.x - point.x) >= WIDTH || Math.abs(other.y - point.y) >= HEIGHT,
    );
  for (const item of [...board.plotlines, ...cards])
    if (item.x !== undefined && item.y !== undefined) put(item.id, { x: item.x, y: item.y });

  // New plot lines go in rows, below everything that already has a place.
  const waiting = board.plotlines.map((line) => ({
    line,
    cards: cards.filter((card) => card.plotlineId === line.id && !at.has(card.id)),
  }));
  const homeless = waiting.filter(({ line }) => !at.has(line.id));
  const across = Math.max(1, Math.ceil(Math.sqrt(homeless.length)));
  let top = taken.length ? Math.max(...taken.map((point) => point.y)) + HEIGHT : 0;
  for (let start = 0; start < homeless.length; start += across) {
    const row = homeless.slice(start, start + across);
    const reach = (count: number, first: number, next: number) =>
      count ? first + ringsFor(count) * next : 0;
    const tall = Math.max(...row.map((item) => reach(item.cards.length, RING_Y, NEXT_Y)));
    let left = 0;
    for (const item of row) {
      const wide = reach(item.cards.length, RING_X, NEXT_X);
      put(item.line.id, { x: left + wide, y: top + tall });
      left += wide * 2 + WIDTH + 40;
    }
    top += tall * 2 + HEIGHT + 40;
  }
  for (const { line, cards: mine } of waiting) {
    const center = at.get(line.id)!;
    let slot = 0;
    for (const card of mine) {
      let point: Point;
      do {
        const step = ringPoint(slot++, mine.length);
        point = { x: center.x + step.x, y: center.y + step.y };
      } while (!free(point));
      put(card.id, point);
    }
  }
  return at;
}

/** Keep these places in the board, so the map opens the way the writer left it. */
export function withPlaces(board: PlotBoard, places: Map<string, Point>): PlotBoard {
  const keep = <T extends { id: string }>(item: T): T => {
    const point = places.get(item.id);
    return point ? { ...item, x: Math.round(point.x), y: Math.round(point.y) } : item;
  };
  return { ...board, plotlines: board.plotlines.map(keep), cards: board.cards.map(keep) };
}

/** Forget the places of these cards and every plot line, so the map lays itself out again. */
export function tidied(board: PlotBoard, cardIds: string[]): PlotBoard {
  const gone = new Set(cardIds);
  const clear = <T extends { x?: number; y?: number }>(item: T): T => {
    const next = { ...item };
    delete next.x;
    delete next.y;
    return next;
  };
  return {
    ...board,
    plotlines: board.plotlines.map(clear),
    cards: board.cards.map((card) => (gone.has(card.id) ? clear(card) : card)),
  };
}
