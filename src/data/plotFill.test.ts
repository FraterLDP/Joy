import { describe, expect, it } from "vitest";
import { addCard, addPlotline, blankCard, emptyBoard } from "./plot";
import {
  acceptPlotProposal,
  lineNamed,
  mergePlotProposals,
  parsePlotProposals,
  plotFillQuestion,
  withoutExisting,
} from "./plotFill";

const chunk = { chapterId: "c1", chapterTitle: "Chapter One" };

describe("plot fill", () => {
  it("names the board's plot lines in the instruction", () => {
    const question = plotFillQuestion([{ name: "Main" }, { name: "Arabella" }]);
    expect(question).toContain("Main; Arabella");
    expect(question).toContain('"cards"');
  });

  it("reads cards from a fenced, chatty answer and ties them to the chapter", () => {
    const raw =
      'Here you go:\n```json\n{"cards":[{"title":"The trial opens","pov":"Calas","goal":"Clear his name","conflict":"The court has decided","tags":["Calas","Nemeton"],"plotline":"Main"},{"title":"n/a"},{"title":""}]}\n```';
    const result = parsePlotProposals(raw, chunk, "Main");
    expect(result.problem).toBeNull();
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      title: "The trial opens",
      pov: "Calas",
      goal: "Clear his name",
      chapterId: "c1",
      chapterTitle: "Chapter One",
      plotline: "Main",
      tags: ["Calas", "Nemeton"],
    });
  });

  it("falls back to the first plot line and drops empty values", () => {
    const result = parsePlotProposals(
      '[{"name":"A quiet road","pov":"unknown","tags":"Caelen, Caelen, Lugh"}]',
      chunk,
      "Main",
    );
    expect(result.proposals[0]).toMatchObject({
      title: "A quiet road",
      pov: "",
      plotline: "Main",
      tags: ["Caelen", "Lugh"],
    });
  });

  it("reports an unreadable answer instead of throwing", () => {
    expect(parsePlotProposals("I could not read that.", chunk, "Main").problem).toMatch(/JSON/);
    expect(parsePlotProposals('{"note":"nothing"}', chunk, "Main").problem).toMatch(/list/);
  });

  it("keeps one card per chapter and title across parts", () => {
    const a = parsePlotProposals('{"cards":[{"title":"The Call"}]}', chunk, "Main").proposals;
    const b = parsePlotProposals(
      '{"cards":[{"title":"the call"},{"title":"Refusal"}]}',
      chunk,
      "Main",
    ).proposals;
    expect(mergePlotProposals(a, b).map((item) => item.title)).toEqual(["The Call", "Refusal"]);
  });

  it("hides drafts that repeat a card already in that chapter", () => {
    let board = emptyBoard();
    board = addCard(board, { ...blankCard(board, "main", "c1", "x"), title: "The Call" });
    const drafts = parsePlotProposals(
      '{"cards":[{"title":"The call"},{"title":"Refusal"}]}',
      chunk,
      "Main",
    ).proposals;
    expect(withoutExisting(drafts, board).map((item) => item.title)).toEqual(["Refusal"]);
  });

  it("accepts onto the named line, or makes the line once when the board has none by that name", () => {
    let board = addPlotline(emptyBoard(), "side", "Arabella");
    const [onSide, onNew, alsoNew] = parsePlotProposals(
      '{"cards":[{"title":"Letter","plotline":"arabella"},{"title":"Fire","plotline":"The Iron War"},{"title":"Smoke","plotline":"the iron war"}]}',
      chunk,
      "Main",
    ).proposals;
    board = acceptPlotProposal(board, onSide!, null, { card: "1", line: "l1" });
    board = acceptPlotProposal(board, onNew!, null, { card: "2", line: "l2" });
    board = acceptPlotProposal(board, alsoNew!, null, { card: "3", line: "l3" });
    expect(board.cards.find((card) => card.id === "1")?.plotlineId).toBe("side");
    expect(board.plotlines.map((line) => line.name)).toEqual(["Main", "Arabella", "The Iron War"]);
    expect(lineNamed(board, "the iron war")?.id).toBe("l2");
    const fire = board.cards.find((card) => card.id === "2")!;
    const smoke = board.cards.find((card) => card.id === "3")!;
    expect(fire).toMatchObject({ plotlineId: "l2", chapterId: "c1", status: "on-the-page" });
    expect(smoke.order).toBe(fire.order + 1);
  });

  it("puts a card on the line the writer picked over the one the model named", () => {
    const board = addPlotline(emptyBoard(), "side", "Arabella");
    const [draft] = parsePlotProposals(
      '{"cards":[{"title":"Letter","plotline":"Main"}]}',
      chunk,
      "Main",
    ).proposals;
    const next = acceptPlotProposal(board, draft!, "side", { card: "1", line: "unused" });
    expect(next.cards[0]?.plotlineId).toBe("side");
    expect(next.plotlines).toHaveLength(2);
  });
});
