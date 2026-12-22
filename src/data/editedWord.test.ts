import {
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  DeletedTextRun,
  Document,
  InsertedTextRun,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import { describe, expect, it } from "vitest";
import { readEditedWord } from "./editedWord";
import { bookToDocx, defaultManuscript } from "./exportBook";
import { splitManuscript } from "./importText";
import {
  isMatterPage,
  placeComments,
  planVersion,
  sceneTitlesToBreaks,
  type ExistingChapter,
} from "./reconcile";
import { anchorNotes } from "./noteAnchors";
import type { MarginNote } from "./types";
import { joinPieces, versionPieces } from "./versionEdits";

const change = { author: "Mara Quill", date: "2026-12-01T00:00:00Z" };

async function word(children: Paragraph[], comments: { id: number; text: string }[] = []) {
  const doc = new Document({
    comments: {
      children: comments.map((item) => ({
        id: item.id,
        author: "Mara Quill",
        date: new Date("2026-12-01T00:00:00Z"),
        children: [new Paragraph(item.text)],
      })),
    },
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(doc);
  return blob.arrayBuffer();
}

const note = (quote: string, body: string) => ({
  id: "n1",
  quote,
  body,
  created: "2026-12-01T00:00:00.000Z",
});

const exported = (chapters: ExistingChapter[], notes: MarginNote[] = []) =>
  chapters.map((chapter) => ({
    title: chapter.title,
    synopsis: "",
    scenes: chapter.scenes.map(({ title, body }, index) => ({
      title,
      body,
      notes: index === 0 ? notes : [],
    })),
  }));

describe("a Word file back from an editor", () => {
  it("keeps who changed what, and the comments with the words they point at", async () => {
    const data = await word(
      [
        new Paragraph({
          children: [
            new TextRun("The colonel "),
            new DeletedTextRun({ text: "refused", id: 1, ...change }),
            new InsertedTextRun({ text: "declined", id: 2, ...change }),
            new TextRun(" to see "),
            new CommentRangeStart(0),
            new TextRun("them"),
            new CommentRangeEnd(0),
            new TextRun({ children: [new CommentReference(0)] }),
            new TextRun(" until 5 * 3 & later."),
          ],
        }),
      ],
      [{ id: 0, text: 'Who is "them" & why?' }],
    );
    const read = await readEditedWord(data);
    expect(read.markdown).toBe("The colonel declined to see them until 5 \\* 3 & later.");
    expect(read.changes).toEqual([
      { author: "Mara Quill", kind: "removed", text: "refused" },
      { author: "Mara Quill", kind: "added", text: "declined" },
    ]);
    expect(read.comments).toHaveLength(1);
    expect(read.comments[0]).toMatchObject({
      author: "Mara Quill",
      quote: "them",
      text: 'Who is "them" & why?',
    });
  });

  it("holds italics together when a change lands inside them", async () => {
    const italic = (text: string) => new TextRun({ text, italics: true });
    const data = await word([
      new Paragraph({
        children: [
          new TextRun("Aboard "),
          italic("The "),
          new InsertedTextRun({ text: "Little ", italics: true, id: 1, ...change }),
          italic("Wren"),
          new DeletedTextRun({ text: " Too", italics: true, id: 2, ...change }),
          new TextRun(" they slept."),
        ],
      }),
    ]);
    expect((await readEditedWord(data)).markdown).toBe("Aboard *The Little Wren* they slept.");
  });

  it("finds nothing to change in a file Joy made itself", async () => {
    const chapters: ExistingChapter[] = [
      {
        id: "c1",
        title: "Chapter One",
        scenes: [
          {
            id: "s1",
            title: "Scene 1",
            body: "Smith &amp; Sons sold *The Wren* for 5 \\* 3.\n\n> A letter, <u>signed</u>.\n\n1984\\. A year.",
          },
          { id: "s2", title: "Scene 2", body: "**Late.** She left.\n\n“No,” he said." },
        ],
      },
      { id: "c2", title: "Chapter Two", scenes: [{ id: "s3", title: "Scene 3", body: "Dawn." }] },
    ];
    const data = await bookToDocx(
      { title: "Lantern Glass", chapters: exported(chapters) },
      {
        ...defaultManuscript,
        sceneBreaks: true,
        frontMatter: true,
        penName: "Ada Writer",
        matter: { dedication: "For Ada.", copyright: "", acknowledgments: "", about: "" },
      },
    );
    const read = await readEditedWord(data.slice().buffer);
    const plans = planVersion(chapters, splitManuscript(read.markdown));
    expect(plans.filter((plan) => plan.status === "changed")).toEqual([]);
    expect(plans.filter((plan) => plan.status === "same").map((plan) => plan.title)).toEqual([
      "Chapter One",
      "Chapter Two",
    ]);
    expect(plans.filter((plan) => plan.status === "new").every(isMatterPage)).toBe(true);
  });
});

describe("comments", () => {
  const chapters: ExistingChapter[] = [
    {
      id: "c1",
      title: "Chapter One",
      scenes: [{ id: "s1", title: "Scene 1", body: "The *old lamp* went out.\n\nShe waited." }],
    },
  ];

  it("go out from margin notes and are not brought back twice", async () => {
    const book = { title: "Lamp", chapters: exported(chapters, [note("old lamp", "Which lamp?")]) };
    const data = await bookToDocx(book, {
      ...defaultManuscript,
      penName: "Ada Writer",
      noteComments: true,
    });
    const read = await readEditedWord(data.slice().buffer);
    expect(read.comments).toMatchObject([
      { author: "Ada Writer", quote: "old lamp", text: "Which lamp?" },
    ]);
    const text = sceneTitlesToBreaks(read.markdown, chapters);
    const plans = planVersion(chapters, splitManuscript(text));
    expect(plans.find((plan) => plan.existingId === "c1")?.status).toBe("same");
    expect(placeComments(read.comments, plans, chapters)).toMatchObject([{ sceneId: "s1" }]);
    const noted = [
      { ...chapters[0]!, scenes: [{ ...chapters[0]!.scenes[0]!, notes: ["Which lamp?"] }] },
    ];
    expect(placeComments(read.comments, plans, noted)).toEqual([]);
    // Without the option, a private note never leaves in the file.
    const plain = await bookToDocx(book, { ...defaultManuscript, penName: "Ada Writer" });
    expect((await readEditedWord(plain.slice().buffer)).comments).toEqual([]);
  });

  it("are marked on the page they quote, unless the words stand in two places", () => {
    const page = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "The " },
            { type: "text", text: "old", marks: [{ type: "italic" }] },
            { type: "text", text: " lamp and the cat." },
          ],
        },
      ],
    };
    const marked = anchorNotes(page, [note("old lamp", "?"), { ...note("the", "?"), id: "n2" }]);
    const parts = marked.content![0]!.content!;
    expect(parts.map((part) => part.text).join("")).toBe("The old lamp and the cat.");
    const held = (id: string) =>
      parts
        .filter((part) => part.marks?.some((mark) => mark.attrs?.noteId === id))
        .map((part) => part.text)
        .join("");
    expect(held("n1")).toBe("old lamp");
    expect(held("n2")).toBe("the");
  });
});

describe("one edit at a time", () => {
  const before = "At the fort the colonel refused to see *them* until morning.\n\nThey slept.";
  const after = "At the fort the colonel declined to see *them* until dawn.\n\nThey slept badly.";

  it("takes the chosen edits and leaves the rest", () => {
    const pieces = versionPieces("s", before, after, [
      { author: "Mara", kind: "added", text: "declined" },
    ]);
    const edits = pieces.filter((piece) => piece.kind === "edit");
    expect(edits.map((edit) => [edit.before, edit.after, edit.author])).toEqual([
      ["refused", "declined", "Mara"],
      ["morning", "dawn", null],
      ["", " badly", null],
    ]);
    expect(joinPieces(pieces, () => false)).toBe(before);
    expect(joinPieces(pieces, () => true)).toBe(after);
    expect(joinPieces(pieces, (id) => id === edits[1]!.id)).toBe(before.replace("morning", "dawn"));
  });

  it("never takes half of an italic phrase, and does not call Joy's own marks edits", () => {
    const italics = versionPieces("s", "Read *The Old Man* now.", "Read The Old Man now.");
    expect(italics.filter((piece) => piece.kind === "edit")).toHaveLength(1);
    const marks = versionPieces("s", "Smith &amp; Sons\\. Go.", "Smith & Sons. Stay.");
    const edits = marks.filter((piece) => piece.kind === "edit");
    expect(edits.map((edit) => [edit.before, edit.after])).toEqual([["Go", "Stay"]]);
    expect(joinPieces(marks, () => true)).toBe("Smith &amp; Sons\\. Stay.");
    // Word does not carry an underline or a quoted block. Taking an edit beside one keeps it.
    const styled = versionPieces("s", "> A <u>signed note</u> came.", "A signed letter came.");
    expect(styled.filter((piece) => piece.kind === "edit")).toHaveLength(1);
    expect(joinPieces(styled, () => true)).toBe("> A <u>signed letter</u> came.");
  });
});
