import { describe, expect, it } from "vitest";
import { readSceneEdits } from "./sceneEdits";
import { applySceneEdits } from "./suggestions";

const body = "“It’s late,” Ada said.\n\nThe lamp burned. She slept. The lamp burned on *slowly*.";
const answer = (edits: unknown, note = "Done.") => JSON.stringify({ note, edits });

describe("edits read from a model", () => {
  it("finds a passage typed with other quotes, and keeps the scene's own quotes", () => {
    const { edits } = readSceneEdits(
      answer([{ find: `"It's late," Ada said.`, replace: `"It's too late," said Ada. 'Go.'` }]),
      body,
    );
    expect(edits).toEqual([
      { find: "“It’s late,” Ada said.", replace: "“It’s too late,” said Ada. ‘Go.’" },
    ]);
    expect(applySceneEdits(body, edits, [0]).body).toContain("“It’s too late,” said Ada.");
  });

  it("leaves out what it cannot place, repeats, overlaps, and changes that change nothing", () => {
    const { edits, skipped } = readSceneEdits(
      answer([
        { find: "The lamp burned", replace: "It burned" },
        { find: "not there", replace: "x" },
        { find: "She slept.", replace: "She dozed." },
        { find: "slept. The lamp", replace: "x" },
        { find: "on *slowly*.", replace: "on *slowly*." },
        { find: "", replace: "x" },
        { find: "Ada" },
        null,
      ]),
      body,
    );
    expect(edits).toEqual([{ find: "She slept.", replace: "She dozed." }]);
    expect(skipped).toBe(6);
  });

  it("keeps to the selected passage", () => {
    const { edits, skipped } = readSceneEdits(
      answer([
        { find: "She slept.", replace: "She dozed." },
        { find: "Ada said", replace: "said Ada" },
      ]),
      body,
      "The lamp burned. She slept.",
    );
    expect(edits.map(({ find }) => find)).toEqual(["She slept."]);
    expect(skipped).toBe(1);
  });

  it("reads fenced answers, bare lists, and the whole edits of a cut answer", () => {
    const edit = { find: "She slept.", replace: "She dozed." };
    expect(readSceneEdits("```json\n" + answer([edit]) + "\n```", body).note).toBe("Done.");
    expect(readSceneEdits(JSON.stringify([edit]), body).edits).toEqual([edit]);
    expect(
      readSceneEdits(answer([edit, { find: "Ada said", replace: "said Ada" }]).slice(0, -14), body)
        .edits,
    ).toEqual([edit]);
    expect(readSceneEdits(answer([], "It works as it is."), body)).toEqual({
      edits: [],
      note: "It works as it is.",
      skipped: 0,
    });
  });

  it("explains an answer in another form", () => {
    expect(() => readSceneEdits("I would cut the second line.", body)).toThrow(/did not answer/);
    expect(() => readSceneEdits('{"text":"no"}', body)).toThrow(/did not answer/);
  });
});
