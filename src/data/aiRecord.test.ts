import { describe, expect, it } from "vitest";
import {
  measure,
  newSentences,
  readRecord,
  recordStart,
  sentencesInEdit,
  statement,
  summarize,
  type RecordRow,
} from "./aiRecord";

const at = "2026-12-22T12:00:00.000Z";
const facts = {
  project: "Kettle Point",
  created: at,
  books: [{ title: "The Lamp", words: 1200 }],
  days: { "2026-12-22": 640, "2026-12-21": -20 },
  unreadable: 0,
  now: "2026-12-23T12:00:00.000Z",
};
const started: RecordRow = { id: "s", at, kind: "started" };

describe("whole sentences", () => {
  const scene = "Maeve came down the hill. She was tired and the rain was cold. “Wait,” she said.";

  it("does not count small changes to the writer's own sentence", () => {
    expect(newSentences(scene, scene.replace("came", "stumbled"))).toBe(0);
    expect(newSentences(scene, scene.replace("She was tired and the", "The"))).toBe(0);
    expect(newSentences(scene, scene.replace(" “Wait,” she said.", ""))).toBe(0);
  });

  it("counts one that is added, and one that is mostly rewritten", () => {
    expect(newSentences(scene, `${scene} The bell had not rung in years.`)).toBe(1);
    expect(
      newSentences(scene, scene.replace("came down the hill", "ran until her lungs burned")),
    ).toBe(1);
    expect(newSentences("", "The bell rang twice. Nobody in town looked up.")).toBe(2);
  });

  it("does not count a sentence that only moved", () => {
    const [a, b] = ["The harbor was quiet that night.", "Nobody saw the boat come in."];
    expect(newSentences(`${a} ${b}`, `${b} ${a}`)).toBe(0);
  });

  it("reads a change with the rest of its paragraph", () => {
    const body = `First paragraph here.\n\n${scene}\n\nLast one.`;
    expect(sentencesInEdit(body, "tired", "weary")).toBe(0);
    expect(sentencesInEdit(body, "tired", "$& weary")).toBe(0);
    expect(
      sentencesInEdit(
        body,
        "She was tired and the rain was cold.",
        "Her boots let in every puddle.",
      ),
    ).toBe(1);
  });

  it("measures the words that went in and out", () => {
    expect(measure("The rain was cold.", "The rain was bitter and cold.")).toEqual({
      added: 2,
      removed: 0,
      sentences: 0,
    });
  });
});

describe("the record", () => {
  it("reads lines in order, once each, and counts what it cannot read", () => {
    const later = { ...started, id: "b", at: "2026-12-24T00:00:00.000Z" };
    const text = [later, started, started].map((row) => JSON.stringify(row)).join("\n");
    const found = readRecord(`${text}\nnot a line\n`);
    expect(found.rows.map((row) => row.id)).toEqual(["s", "b"]);
    expect(found.unreadable).toBe(1);
  });

  it("says no AI was used only for the time it covers", () => {
    expect(statement([started], facts)).toContain(
      "Joy recorded no use of AI in this project since the project was made.",
    );
    const old = statement([started], { ...facts, created: "2026-01-01T00:00:00.000Z" });
    expect(old).toContain("since December 22, 2026, when this record began");
    expect(old).toContain("cannot speak for the time before");
    const before = statement([{ ...started, before: true } as RecordRow], facts);
    expect(before).toContain("already in use in this project before the record began");
    const none = statement([], facts);
    expect(none).toContain("could not be read, so it says nothing about AI");
    expect(none).not.toContain("no use of AI");
    expect(recordStart([], at)).toBeNull();
  });

  it("adds up what was asked, accepted, copied and brought in", () => {
    const rows: RecordRow[] = [
      started,
      { id: "1", at, kind: "asked", task: "Suggest edits", model: "Ollama · story", words: 90 },
      { id: "2", at, kind: "copied", task: "Writing chat", words: 30 },
      {
        id: "3",
        at,
        kind: "accepted",
        what: "scene-edit",
        model: "Ollama · story",
        place: "The ferry",
        changes: 2,
        added: 1,
        removed: 7,
        sentences: 1,
      },
      {
        id: "4",
        at,
        kind: "accepted",
        what: "canon",
        changes: 3,
        added: 0,
        removed: 0,
        sentences: 0,
      },
      { id: "5", at, kind: "imported", words: 5000 },
    ];
    expect(summarize(rows)).toEqual([
      "AI was asked 1 time, using Ollama · story.",
      "2 suggestions went into the manuscript: 1 word added and 7 words taken out.",
      "1 sentence in the manuscript came mostly or wholly from AI when accepted.",
      "Accepted beside the manuscript: 3 World entries.",
      "An AI reply was copied 1 time. Joy does not know where it was pasted.",
    ]);
    const text = statement(rows, facts);
    expect(text).not.toContain("no use of AI");
    expect(text).toContain("2 revisions in “The ferry”, from Ollama · story.");
    expect(text).toContain("5,000 words");
    expect(text).toContain("- 2026-12-21: -20\n- 2026-12-22: +640");
    expect(text).toContain("does not prove it");
  });
});
