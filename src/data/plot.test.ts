import { describe, expect, it } from "vitest";
import {
  BEAT_TEMPLATES,
  cardsFromTemplate,
  plotlineForBeats,
  filterCards,
  inStoryOrder,
  seriesRows,
  type PlotCard,
} from "./plot";

describe("plot board", () => {
  it("places template beats onto chapters in order and leaves the rest unplaced", () => {
    const template = BEAT_TEMPLATES.find((item) => item.id === "seven-point")!;
    const cards = cardsFromTemplate(
      template,
      "main",
      ["c1", "c2"],
      template.beats.map((_, index) => `b${index}`),
    );
    expect(cards).toHaveLength(7);
    expect(cards[0]?.chapterId).toBe("c1");
    expect(cards[1]?.chapterId).toBe("c2");
    expect(cards[2]?.chapterId).toBeNull();
    expect(cards[0]?.goal.length).toBeGreaterThan(10);
  });

  it("includes more built-in sheets in original wording", () => {
    const ids = BEAT_TEMPLATES.map((template) => template.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "five-movements",
        "circle-of-change",
        "question-and-answer",
        "two-people",
        "road-out",
        "a-person-changes",
      ]),
    );
    const names = BEAT_TEMPLATES.flatMap((template) => template.beats.map((beat) => beat.name));
    expect(names).not.toContain("Dark Night of the Soul");
    expect(names).not.toContain("All Is Lost");
    expect(names).not.toContain("Break into Two");
    const sheet = BEAT_TEMPLATES.find((template) => template.id === "a-person-changes")!;
    expect(cardsFromTemplate(sheet, "main", ["c1"], ["only"])[0]?.title).toBe("What they want");
  });

  it("lands a beat sheet on the chosen plot line, not always the first", () => {
    expect(plotlineForBeats([{ id: "main" }, { id: "harbor" }], "harbor")).toBe("harbor");
    expect(plotlineForBeats([{ id: "main" }, { id: "harbor" }], "missing")).toBe("main");
    expect(plotlineForBeats([], "harbor")).toBeNull();
  });

  it("finds cards by any words in them, or by plot line", () => {
    const cards: PlotCard[] = [
      {
        id: "a",
        plotlineId: "main",
        chapterId: "c1",
        sceneId: null,
        title: "Arrival",
        pov: "Ada",
        goal: "",
        conflict: "",
        status: "not-started",
        color: "#8d4e34",
        tags: ["harbor"],
        custom: [],
        order: 0,
      },
      {
        id: "b",
        plotlineId: "main",
        chapterId: "c1",
        sceneId: null,
        title: "Market",
        pov: "Bo",
        goal: "",
        conflict: "",
        status: "settled",
        color: "#8d4e34",
        tags: ["city"],
        custom: [],
        order: 1,
      },
    ];
    expect(filterCards(cards, { text: "ada" }).map((card) => card.id)).toEqual(["a"]);
    expect(filterCards(cards, { text: "HARBOR arr" }).map((card) => card.id)).toEqual(["a"]);
    expect(filterCards(cards, { text: "city" }).map((card) => card.id)).toEqual(["b"]);
    expect(filterCards(cards, { text: "", plotlineId: "side" })).toEqual([]);
    expect(filterCards(cards, {})).toHaveLength(2);
  });

  it("spreads a beat sheet over a book with enough chapters", () => {
    const template = BEAT_TEMPLATES.find((item) => item.id === "seven-point")!;
    const chapters = ["c1", "c2", "c3", "c4"];
    const cards = cardsFromTemplate(template, "main", chapters, [], 5);
    expect(cards[0]).toMatchObject({ chapterId: "c1", order: 5 });
    expect(cards[6]?.chapterId).toBe("c4");
    expect(cards.every((card) => card.chapterId)).toBe(true);
    expect(inStoryOrder(cards, chapters)).toEqual(cards);
  });

  it("counts cards for each book in a series", () => {
    const cards = cardsFromTemplate(BEAT_TEMPLATES[1]!, "main", ["c1"], ["only"]);
    const rows = seriesRows(
      [{ id: "book", title: "Harbor" }],
      [{ id: "c1", parentId: "book" }],
      cards,
    );
    expect(rows[0]).toMatchObject({ chapters: 1, cards: 1, settled: 0 });
  });
});
