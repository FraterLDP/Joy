import { describe, expect, it } from "vitest";
import { emptyBoard } from "./plot";
import {
  IDEA_MARKER,
  addIdeas,
  addStar,
  booksIn,
  canonEntryFor,
  chaptersIn,
  emptyBank,
  entryTypeFor,
  insertMarker,
  liveStars,
  makeIdea,
  markPlaced,
  newSession,
  normalizeBank,
  parsePulledIdeas,
  plotCardFor,
  removeStar,
  searchIdeas,
  searchSessions,
  sessionWords,
  splitIdeas,
  titleFrom,
} from "./slate";
import { templatesFor } from "./templates";
import type { NodeMeta } from "./types";

const at = "2026-12-06T12:00:00.000Z";

function session(body: string, id = "s1", created = at) {
  return { ...newSession(id, new Date(created)), body };
}

describe("ideas inside a session", () => {
  it("splits on the marker line and drops empty pieces", () => {
    const body = `A drifter rides in.\n\n${IDEA_MARKER}\n\nThe well has gone dry.\n${IDEA_MARKER}\n\n`;
    expect(splitIdeas(body)).toEqual(["A drifter rides in.", "The well has gone dry."]);
    expect(splitIdeas("")).toEqual([]);
  });

  it("does not count the marker as words", () => {
    expect(sessionWords(`one two\n${IDEA_MARKER}\nthree`)).toBe(3);
  });

  it("puts the marker on its own line and moves the caret past it", () => {
    const { body, caret } = insertMarker("He said no", 10);
    expect(body).toBe(`He said no\n\n${IDEA_MARKER}\n\n`);
    expect(caret).toBe(body.length);
    const mid = insertMarker("first\nsecond", 6);
    expect(mid.body).toBe(`first\n\n${IDEA_MARKER}\n\nsecond`);
    expect(mid.body.slice(mid.caret)).toBe("second");
    expect(insertMarker("", 0).body).toBe(`${IDEA_MARKER}\n\n`);
  });

  it("makes a short title from the first words", () => {
    expect(titleFrom("The old marshal never liked trains, not once in his life")).toBe(
      "The old marshal never liked trains, not once…",
    );
    expect(titleFrom("   \n  ")).toBe("Untitled idea");
  });
});

describe("stars and search", () => {
  it("stars a passage once and forgets stars whose passage is gone", () => {
    let page = session("The river took the bridge. Nobody wept.");
    page = addStar(page, "Nobody wept.", "a", at);
    expect(addStar(page, " Nobody wept. ", "b", at)).toBe(page);
    expect(addStar(page, "   ", "c", at)).toBe(page);
    expect(liveStars(page).map((star) => star.quote)).toEqual(["Nobody wept."]);
    expect(liveStars({ ...page, body: "The river took the bridge." })).toEqual([]);
    expect(removeStar(page, "a").stars).toEqual([]);
  });

  it("finds sessions by every word, newest first, with a snippet", () => {
    const older = session(
      "The marshal rode north to Silverton.",
      "old",
      "2026-12-01T10:00:00.000Z",
    );
    const newer = session("A marshal and a thief share a fire.", "new", "2026-12-05T10:00:00.000Z");
    const hits = searchSessions([older, newer], "marshal");
    expect(hits.map((hit) => hit.session.id)).toEqual(["new", "old"]);
    expect(
      searchSessions([older, newer], "marshal silverton").map((hit) => hit.session.id),
    ).toEqual(["old"]);
    expect(hits[1]?.snippet).toContain("marshal");
    const starred = addStar(session("Plain text.", "st"), "Plain text.", "x", at);
    expect(searchSessions([starred], "plain")).toHaveLength(1);
  });
});

describe("the idea bank", () => {
  it("keeps the same idea from the same session once", () => {
    const one = makeIdea({ body: "A dry well.", sessionId: "s1" }, "i1", at);
    const same = makeIdea({ body: "a  dry well", sessionId: "s1" }, "i2", at);
    const elsewhere = makeIdea({ body: "A dry well.", sessionId: "s2" }, "i3", at);
    const { bank, added } = addIdeas(emptyBank(), [one, same, elsewhere]);
    expect(added).toBe(2);
    expect(bank.ideas.map((idea) => idea.id)).toEqual(["i1", "i3"]);
  });

  it("filters open and sent ideas and searches them", () => {
    const open = makeIdea({ body: "A dry well.", kind: "place" }, "i1", at);
    const sent = markPlaced(makeIdea({ body: "The thief's daughter." }, "i2", at), {
      target: "scene",
      targetId: "x",
      label: "Scene",
      at,
    });
    expect(searchIdeas([open, sent], "", "open").map((idea) => idea.id)).toEqual(["i1"]);
    expect(searchIdeas([open, sent], "", "placed").map((idea) => idea.id)).toEqual(["i2"]);
    expect(searchIdeas([open, sent], "place", "all").map((idea) => idea.id)).toEqual(["i1"]);
  });

  it("reads a hand-edited bank without breaking", () => {
    expect(normalizeBank(null)).toEqual({ ideas: [] });
    const bank = normalizeBank({
      ideas: [
        { id: "ok", kind: "nonsense", body: "Keep me", created: at },
        { id: "", body: "no id" },
        { id: "empty", body: "   " },
        "not an idea",
      ],
    });
    expect(bank.ideas.map((idea) => idea.id)).toEqual(["ok"]);
    expect(bank.ideas[0]?.kind).toBe("other");
    expect(bank.ideas[0]?.placed).toEqual([]);
  });
});

describe("pull it apart answers", () => {
  it("reads ideas and skips bad items", () => {
    const { ideas, problem } = parsePulledIdeas(
      'Sure! {"ideas":[{"kind":"Character","title":"The marshal","text":"Law is the law."},{"kind":"twist","text":"He hangs the wrong man."},{"kind":"scene","text":""}]}',
    );
    expect(problem).toBeNull();
    expect(ideas).toEqual([
      { kind: "character", title: "The marshal", body: "Law is the law." },
      { kind: "plot", title: "He hangs the wrong man", body: "He hangs the wrong man." },
    ]);
  });

  it("says so when the answer is not JSON", () => {
    expect(parsePulledIdeas("I could not do that.").problem).toMatch(/JSON/);
  });
});

describe("sending an idea to a book", () => {
  const nodes = [
    { id: "series", kind: "series", parentId: null, title: "Deacon", order: 0 },
    { id: "b2", kind: "book", parentId: "series", title: "Two", order: 1 },
    { id: "b1", kind: "book", parentId: "series", title: "One", order: 0 },
    { id: "c2", kind: "chapter", parentId: "b1", title: "Chapter 2", order: 1 },
    { id: "c1", kind: "chapter", parentId: "b1", title: "Chapter 1", order: 0 },
  ] as unknown as NodeMeta[];

  it("lists books in binder order and their chapters", () => {
    expect(booksIn(nodes)).toEqual([
      { id: "b1", title: "One (Deacon)" },
      { id: "b2", title: "Two (Deacon)" },
    ]);
    expect(chaptersIn(nodes, "b1").map((node) => node.id)).toEqual(["c1", "c2"]);
  });

  it("makes a plot card at the end of its cell and leaves the rest of the board alone", () => {
    const idea = makeIdea(
      { title: "Ambush", body: "Pinkertons wait in the express car." },
      "i",
      at,
    );
    const first = plotCardFor(idea, emptyBoard(), null, "c1", "card1");
    expect(first.card).toMatchObject({
      title: "Ambush",
      goal: "Pinkertons wait in the express car.",
      plotlineId: "main",
      chapterId: "c1",
      order: 0,
      tags: ["blank slate"],
    });
    const second = plotCardFor(idea, first.board, "main", "c1", "card2");
    expect(second.card.order).toBe(1);
    expect(second.board.cards.map((card) => card.id)).toEqual(["card1", "card2"]);
    const blank = plotCardFor(idea, { plotlines: [], cards: [] }, null, null, "card3");
    expect(blank.board.plotlines.map((line) => line.id)).toEqual(["main"]);
  });

  it("makes a canon entry of the right type with that type's fields", () => {
    const idea = makeIdea({ kind: "character", title: "Saul", body: "Older brother." }, "i", at);
    const type = entryTypeFor(idea.kind);
    expect(type).toBe("character");
    expect(entryTypeFor("line")).toBe("lore");
    const entry = canonEntryFor(idea, type, templatesFor([]), "e1", at);
    expect(entry).toMatchObject({
      id: "e1",
      entryType: "character",
      title: "Saul",
      body: "Older brother.",
    });
    expect(entry.fields.length).toBeGreaterThan(0);
  });
});
