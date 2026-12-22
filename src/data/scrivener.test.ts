import { describe, expect, it } from "vitest";
import { scrivenerFiles } from "./fixtures/scrivener";
import { htmlToMarkdown } from "./importText";
import { readRtf } from "./rtf";
import { readScrivener, type ProjectFiles } from "./scrivener";

const files = (texts: Record<string, string>): ProjectFiles =>
  new Map(
    Object.entries(texts).map(([path, text]) => [
      path,
      () => Promise.resolve(new TextEncoder().encode(text).slice().buffer),
    ]),
  );

const markdown = (rtf: string) => htmlToMarkdown(readRtf(rtf));

describe("a Scrivener project", () => {
  it("keeps chapters, scenes, words, and what is written about them", async () => {
    const project = await readScrivener(files(scrivenerFiles));
    expect(project.title).toBe("Lantern");
    expect(project.chapters.map((chapter) => chapter.title)).toEqual([
      "Part One: The Barn",
      "The River",
      "Epilogue",
    ]);
    const [barn, river] = project.chapters;
    expect(barn!.synopsis).toBe("Two strangers shelter.");
    expect(barn!.scenes![0]).toEqual({
      title: "Hay & Dust",
      body: [
        "The colonel “refused” to see them. She boarded *The Little Wren*, <u>underlined</u>, for 5 \\* 3.",
        "1984\\. That was the year — a café by the well.",
        "“Go,” he said. 😀",
      ].join("\n\n"),
      synopsis: "They reach the fort.",
      status: "First Draft",
      labels: ["Ada"],
      notes: [
        { quote: "the well", body: "How deep is it?" },
        { quote: "", body: "Check the date." },
      ],
    });
    // A scene that is only planned is kept, with its synopsis.
    expect(river!.scenes).toMatchObject([
      { title: "Crossing", body: "", synopsis: "The crossing goes wrong." },
    ]);
  });

  it("puts research in the Library, people in World, and says what it leaves", async () => {
    const project = await readScrivener(files(scrivenerFiles));
    expect(project.library).toMatchObject([
      { title: "Well depths", tags: ["Research"], body: "• Forty feet.\n\n2. Stone lined." },
    ]);
    expect(project.entries).toEqual([
      { entryType: "character", title: "Ada Wren", body: "Keeps the lamp." },
    ]);
    expect(project.left).toEqual(["Map of the valley", "Template Sheets"]);
    expect(JSON.stringify(project)).not.toContain("Thrown away");
  });

  it("reads the older layout, with numbered files", async () => {
    const project = await readScrivener(
      files({
        "Old.scriv/project.scrivx":
          '<ScrivenerProject><Binder><BinderItem ID="0" Type="DraftFolder"><Title>Draft</Title><Children><BinderItem ID="7" Type="Text"><Title>One</Title></BinderItem></Children></BinderItem></Binder></ScrivenerProject>',
        "Old.scriv/Files/Docs/7.rtf": String.raw`{\rtf1\ansi First.\par\pard Second.\par}`,
        "Old.scriv/Files/Docs/7_synopsis.txt": "A start.",
        "Old.scriv/Files/Docs/7_notes.rtf": String.raw`{\rtf1\ansi A note.}`,
      }),
    );
    expect(project.chapters[0]).toMatchObject({
      title: "One",
      scenes: [
        {
          title: "One",
          body: "First.\n\nSecond.",
          synopsis: "A start.",
          notes: [{ quote: "", body: "A note." }],
        },
      ],
    });
  });

  it("says so when the folder is something else", async () => {
    await expect(readScrivener(files({ "a/b.txt": "hi" }))).rejects.toThrow("not a Scrivener");
  });
});

describe("RTF", () => {
  it("leaves out settings, pictures, and hidden groups, and keeps the words", () => {
    expect(
      markdown(
        String.raw`{\rtf1\mac{\stylesheet{\s1 Heading;}}{\info{\author Someone}}{\*\weird Hidden}Caf\'8e {\b bold \i both}{\pict 0a0b}\line next\par{\i All italic.}\par Braces \{ok\}}`,
      ),
    ).toBe("Café **bold** ***both***\nnext\n\n*All italic.*\n\nBraces {ok}");
  });
});
