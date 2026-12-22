import { describe, expect, it } from "vitest";
import {
  LINES_PER_PAGE,
  readFinalDraft,
  readFountain,
  readScript,
  scriptKinds,
  scriptPages,
  scriptScenes,
  toFinalDraft,
  toFountain,
  withKind,
} from "./screenplay";
import { runsText } from "./manuscriptText";
import type { BookExport } from "./types";

const SCENE = `INT. LIGHTHOUSE - NIGHT

Rain on the glass. *Nothing* moves.

JUNE (V.O.)

(quietly)

You said the lamp was out.

She waits.

CUT TO:`;

const book = (...bodies: string[]): BookExport => ({
  title: "Low Water",
  chapters: [
    {
      title: "Act 1",
      synopsis: "",
      scenes: bodies.map((body, index) => ({ title: `Scene ${index + 1}`, body })),
    },
  ],
});
const options = { author: "Ada Quill", contact: "ada@example.com", acts: false };

describe("scripts", () => {
  it("knows each part of the page from its words", () => {
    expect(readScript(SCENE).map((part) => part.kind)).toEqual([
      "heading",
      "action",
      "character",
      "parenthetical",
      "dialogue",
      "action",
      "transition",
    ]);
  });

  it("lets a mark overrule the words, and keeps the mark off the page", () => {
    const parts = readScript("!BANG\n\n@McCoy\n\nHe's dead.\n\n.THE MOON\n\n\\>Smash cut");
    expect(parts.map((part) => [part.kind, runsText(part.runs)])).toEqual([
      ["action", "BANG"],
      ["character", "MCCOY"],
      ["dialogue", "He's dead."],
      ["heading", "THE MOON"],
      ["transition", "SMASH CUT"],
    ]);
    expect(scriptKinds(["JUNE", "", "Hello"])).toEqual(["character", "dialogue", "dialogue"]);
    expect(scriptKinds(["He says NO.", "...and then", "1984"])).toEqual([
      "action",
      "action",
      "action",
    ]);
  });

  it("changes a paragraph's kind with the fewest marks, and changes it back", () => {
    expect(withKind("June", "character", false)).toBe("@June");
    expect(withKind("JUNE", "character", false)).toBe("JUNE");
    expect(withKind("@June", "action", false)).toBe("June");
    expect(withKind("JUNE", "action", false)).toBe("!JUNE");
    expect(withKind("beat", "parenthetical", true)).toBe("(beat)");
    expect(withKind("(beat)", "dialogue", true)).toBe("beat");
    expect(withKind("int. house - day", "heading", false)).toBe("int. house - day");
  });

  it("breaks pages the way a script reader expects", () => {
    const speech = Array.from({ length: 600 }, (_, n) => `word${n}`).join(" ");
    const pages = scriptPages(scriptScenes(book(`INT. A - DAY\n\nLook.\n\nJUNE\n\n${speech}`)));
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((page) => page.length <= LINES_PER_PAGE)).toBe(true);
    expect(runsText(pages[0]!.at(-1)!.runs)).toBe("(MORE)");
    expect(runsText(pages[1]![0]!.runs)).toBe("JUNE (CONT'D)");
    const said = pages
      .flat()
      .map((line) => runsText(line.runs))
      .join(" ");
    for (const n of [0, 250, 599]) expect(said).toContain(`word${n}`);
  });

  it("never leaves a scene heading or a name at the foot of a page", () => {
    for (let lines = 40; lines < 56; lines += 1) {
      const filler = Array.from({ length: lines / 2 }, (_, n) => `Line ${n} of it.`).join("\n\n");
      const pages = scriptPages(
        scriptScenes(book(`${filler}\n\nJUNE\n\nHello there.`, "INT. B - DAY\n\nMore.\n\nAgain.")),
      );
      for (const page of pages) {
        const last = runsText(page.at(-1)!.runs);
        expect(["JUNE", "INT. B - DAY"]).not.toContain(last);
        expect(page.length).toBeLessThanOrEqual(LINES_PER_PAGE);
      }
    }
  });

  const shape = (text: string) => readScript(text).map((p) => [p.kind, runsText(p.runs)]);

  it("writes Fountain and reads the same script back", () => {
    const file = toFountain(
      book(SCENE, "EXT. BEACH - DAY\n\n!SILENCE\n\n@McCoy\n\nWell."),
      options,
    );
    expect(file).toContain("Title: Low Water");
    expect(file).toContain("JUNE (V.O.)\n(quietly)\nYou said the lamp was out.");
    const back = readFountain(file);
    expect(back.title).toBe("Low Water");
    expect(back.chapters[0]?.title).toBe("Act 1");
    expect(back.chapters[0]?.scenes?.map((scene) => scene.title)).toEqual([
      "INT. LIGHTHOUSE - NIGHT",
      "EXT. BEACH - DAY",
    ]);
    expect(shape(back.chapters[0]!.scenes![0]!.body)).toEqual(shape(SCENE));
    expect(shape(back.chapters[0]!.scenes![1]!.body)).toEqual([
      ["heading", "EXT. BEACH - DAY"],
      ["action", "SILENCE"],
      ["character", "MCCOY"],
      ["dialogue", "Well."],
    ]);
  });

  it("writes a Final Draft file and reads the same script back", () => {
    const file = toFinalDraft(book(`${SCENE}\n\nTom & <Jerry>.`), options);
    expect(file).toContain(`<Paragraph Type="Scene Heading"><Text>INT. LIGHTHOUSE - NIGHT</Text>`);
    expect(file).toContain(`<Text Style="Italic">Nothing</Text>`);
    const back = readFinalDraft(file);
    expect(back.title).toBe("LOW WATER");
    expect(shape(back.chapters[0]!.scenes![0]!.body)).toEqual([
      ...shape(SCENE),
      ["action", "Tom & <Jerry>."],
    ]);
  });

  it("reads action before the first heading, dual dialogue, and drops notes", () => {
    const { chapters } = readFountain(
      "FADE IN:\n\nBlack. [[check this]]\n\nINT. HALL - DAY #4#\n\nBOB\nHi.\n\nANN ^\nHi.\n\n/* cut */",
    );
    expect(chapters[0]?.scenes?.map((scene) => scene.title)).toEqual([
      "Opening",
      "INT. HALL - DAY",
    ]);
    expect(shape(chapters[0]!.scenes![1]!.body)).toEqual([
      ["heading", "INT. HALL - DAY"],
      ["character", "BOB"],
      ["dialogue", "Hi."],
      ["character", "ANN"],
      ["dialogue", "Hi."],
    ]);
    expect(JSON.stringify(chapters)).not.toContain("check this");
  });

  it("refuses a file that is not a script", () => {
    expect(() => readFinalDraft("<html/>")).toThrow("not a Final Draft script");
  });
});
