import { describe, expect, it } from "vitest";
import { addCard, addPlotline, blankCard, emptyBoard, type PlotBoard } from "./plot";
import { mapLayout, tidied, withPlaces, type Point } from "./plotMap";

function board(perLine: number): PlotBoard {
  let next = addPlotline(addPlotline(emptyBoard(), "side"), "third");
  for (const line of ["main", "side", "third"])
    for (let index = 0; index < perLine; index += 1)
      next = addCard(next, blankCard(next, line, null, `${line}-${index}`));
  return next;
}

function overlaps(points: Point[]): number {
  let count = 0;
  points.forEach((a, index) =>
    points.slice(index + 1).forEach((b) => {
      if (Math.abs(a.x - b.x) < 180 && Math.abs(a.y - b.y) < 80) count += 1;
    }),
  );
  return count;
}

describe("the mind map's layout", () => {
  it.each([0, 1, 8, 30])("gives %i cards a line their own space", (perLine) => {
    const made = board(perLine);
    const places = mapLayout(made, made.cards);
    expect(places.size).toBe(3 + perLine * 3);
    expect(overlaps([...places.values()])).toBe(0);
  });

  it("keeps what the writer arranged and fits new cards around it", () => {
    let made = board(3);
    made = withPlaces(made, mapLayout(made, made.cards));
    made.cards[0] = { ...made.cards[0]!, x: -900, y: 41 };
    const before = mapLayout(made, made.cards);
    made = addPlotline(addCard(made, blankCard(made, "side", null, "new")), "fourth");
    const after = mapLayout(made, made.cards);
    expect(after.get("main-0")).toEqual({ x: -900, y: 41 });
    for (const [id, point] of before) expect(after.get(id)).toEqual(point);
    expect(overlaps([...after.values()])).toBe(0);
  });

  it("tidies one book's cards and leaves another book's alone", () => {
    let made = board(2);
    made = withPlaces(made, mapLayout(made, made.cards));
    const next = tidied(made, ["main-0"]);
    expect(next.plotlines[0]).not.toHaveProperty("x");
    expect(next.cards[0]).not.toHaveProperty("x");
    expect(next.cards[1]?.x).toBe(made.cards[1]?.x);
  });
});
