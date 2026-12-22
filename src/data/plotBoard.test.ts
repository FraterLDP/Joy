import { describe, expect, it } from "vitest";
import {
  addCard,
  cardColor,
  addPlotline,
  blankCard,
  emptyBoard,
  inStoryOrder,
  linkCards,
  placeCard,
  plotlineHeir,
  removeCard,
  removePlotline,
  stepCard,
  updatePlotline,
  type PlotBoard,
} from "./plot";

function twoLines(): PlotBoard {
  return addPlotline(emptyBoard(), "side", "Side");
}

describe("plot board editing", () => {
  it("adds a blank card in one place, after the cards already there, in the line's color", () => {
    let board = twoLines();
    const first = blankCard(board, "side", "c1", "a");
    board = addCard(board, first);
    const second = blankCard(board, "side", "c1", "b");
    board = addCard(board, second);
    const unplaced = blankCard(board, "side", null, "c");
    expect(first).toMatchObject({ plotlineId: "side", chapterId: "c1", order: 0 });
    expect(second.order).toBe(1);
    expect(unplaced.order).toBe(2);
    expect(cardColor(first, board.plotlines)).toBe(board.plotlines[1]?.color);
    expect(first.title).toBe("New card");
    expect(board.cards).toHaveLength(2);
  });

  it("deletes one card and leaves the rest", () => {
    let board = twoLines();
    board = addCard(board, blankCard(board, "main", "c1", "a"));
    board = addCard(board, blankCard(board, "main", "c1", "b"));
    expect(removeCard(board, "a").cards.map((card) => card.id)).toEqual(["b"]);
  });

  it("renames and recolors a plot line, and ignores a blank name", () => {
    let board = twoLines();
    board = updatePlotline(board, "side", { name: "  Arabella  " });
    expect(board.plotlines[1]?.name).toBe("Arabella");
    board = updatePlotline(board, "side", { name: "   " });
    expect(board.plotlines[1]?.name).toBe("Arabella");
    board = updatePlotline(board, "side", { color: "#3d5a73" });
    expect(board.plotlines[1]).toMatchObject({ name: "Arabella", color: "#3d5a73" });
    expect(board.plotlines[0]?.name).toBe("Main");
  });

  it("deletes a plot line, moving its cards to the first other line in the same chapters", () => {
    let board = twoLines();
    board = addCard(board, blankCard(board, "main", "c1", "m"));
    board = addCard(board, blankCard(board, "side", "c1", "s1"));
    board = addCard(board, blankCard(board, "side", null, "s2"));
    const next = removePlotline(board, "side");
    expect(next.plotlines.map((line) => line.id)).toEqual(["main"]);
    expect(next.cards).toHaveLength(3);
    expect(next.cards.find((card) => card.id === "s1")).toMatchObject({
      plotlineId: "main",
      chapterId: "c1",
    });
    expect(next.cards.find((card) => card.id === "s2")?.chapterId).toBeNull();
    expect(new Set(next.cards.map((card) => card.order)).size).toBe(3);
  });

  it("never deletes the last plot line", () => {
    const board = emptyBoard();
    expect(plotlineHeir(board, "main")).toBeNull();
    expect(removePlotline(board, "main")).toBe(board);
  });

  const ids = (board: PlotBoard) => inStoryOrder(board.cards, ["c1", "c2"]).map((card) => card.id);
  function three() {
    let board = twoLines();
    for (const id of ["a", "b", "c"]) board = addCard(board, blankCard(board, "main", "c1", id));
    return board;
  }

  it("places a card before another one, or last, anywhere on the board", () => {
    const board = three();
    expect(ids(placeCard(board, "c", {}, "a"))).toEqual(["c", "a", "b"]);
    expect(ids(placeCard(board, "a", {}, null))).toEqual(["b", "c", "a"]);
    const moved = placeCard(board, "a", { plotlineId: "side", chapterId: "c2" }, null);
    expect(moved.cards.find((card) => card.id === "a")).toMatchObject({
      plotlineId: "side",
      chapterId: "c2",
    });
    expect(ids(moved)).toEqual(["b", "c", "a"]);
    expect(placeCard(board, "a", { plotlineId: "nowhere" }, null)).toBe(board);
    expect(placeCard(board, "a", {}, "a")).toBe(board);
  });

  it("orders boards made before cards had one running order", () => {
    // Each cell used to count from zero, so orders repeat across plot lines.
    const board = three();
    board.cards = board.cards.map((card) => ({ ...card, order: 0 }));
    expect(ids(placeCard(board, "c", {}, "b"))).toEqual(["a", "c", "b"]);
  });

  it("steps a card earlier and later in its list, and stops at the ends", () => {
    const board = three();
    const list = inStoryOrder(board.cards, ["c1"]);
    expect(ids(stepCard(board, "b", list, -1)!)).toEqual(["b", "a", "c"]);
    expect(ids(stepCard(board, "b", list, 1)!)).toEqual(["a", "c", "b"]);
    expect(stepCard(board, "a", list, -1)).toBeNull();
    expect(stepCard(board, "c", list, 1)).toBeNull();
  });

  it("links two cards once, and deleting a card takes its links with it", () => {
    let board = linkCards(three(), "a", "b", "one");
    board = linkCards(board, "b", "a", "again");
    board = linkCards(board, "a", "a", "self");
    board = linkCards(board, "a", "gone", "missing");
    expect(board.links).toEqual([{ id: "one", from: "a", to: "b", label: "" }]);
    expect(removePlotline(board, "side").links).toHaveLength(1);
    expect(removeCard(board, "b").links).toEqual([]);
  });

  it("keeps a card's own color, and lets the rest follow their plot line", () => {
    let board = three();
    const line = board.plotlines[0]!;
    board.cards[0]!.color = line.color;
    board.cards[1]!.color = "#6b5278";
    board = updatePlotline(board, "main", { color: "#3d5a73" });
    expect(board.cards.map((card) => cardColor(card, board.plotlines))).toEqual([
      "#3d5a73",
      "#6b5278",
      "#3d5a73",
    ]);
  });
});
