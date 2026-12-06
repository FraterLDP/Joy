import { describe, expect, it } from "vitest";
import {
  addCard,
  addPlotline,
  blankCard,
  emptyBoard,
  moveCard,
  plotlineHeir,
  removeCard,
  removePlotline,
  updatePlotline,
  type PlotBoard,
} from "./plot";

function twoLines(): PlotBoard {
  return addPlotline(emptyBoard(), "side", "Side");
}

describe("plot board editing", () => {
  it("adds a blank card to one cell, after the cards already there, in the line's color", () => {
    let board = twoLines();
    const first = blankCard(board, "side", "c1", "a");
    board = addCard(board, first);
    const second = blankCard(board, "side", "c1", "b");
    board = addCard(board, second);
    const unplaced = blankCard(board, "side", null, "c");
    expect(first).toMatchObject({ plotlineId: "side", chapterId: "c1", order: 0 });
    expect(second.order).toBe(1);
    expect(unplaced.order).toBe(0);
    expect(first.color).toBe(board.plotlines[1]?.color);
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

  it("moves a card to the end of another cell and ignores unknown lines", () => {
    let board = twoLines();
    board = addCard(board, blankCard(board, "side", "c2", "x"));
    board = addCard(board, blankCard(board, "main", "c1", "a"));
    const moved = moveCard(board, "a", "side", "c2");
    expect(moved.cards.find((card) => card.id === "a")).toMatchObject({
      plotlineId: "side",
      chapterId: "c2",
      order: 1,
    });
    expect(moveCard(board, "a", "nowhere", "c2")).toBe(board);
    expect(moveCard(board, "a", "main", "c1")).toBe(board);
  });
});
