import { Document, HeadingLevel, ImageRun, Packer, Paragraph, TextRun } from "docx";
import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { addImportedChapters, lostPicturesNote } from "./importTarget";
import { readManuscriptFile } from "./importText";
import { planVersion } from "./reconcile";
import { keepOwnPictures } from "./versionEdits";

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  ),
  (letter) => letter.charCodeAt(0),
);

const image = (description = "") =>
  new ImageRun({
    type: "png",
    data: PNG,
    transformation: { width: 40, height: 40 },
    altText: { title: "", description, name: "" },
  });

async function wordFile(children: Paragraph[]): Promise<File> {
  const blob = await Packer.toBlob(new Document({ sections: [{ children }] }));
  return new File([blob], "Harbor.docx");
}

const heading = (children: (TextRun | ImageRun)[]) =>
  new Paragraph({ heading: HeadingLevel.HEADING_1, children });

describe("pictures in a Word file", () => {
  it("come in where they stood, each on a line of its own", async () => {
    const [one, two] = await readManuscriptFile(
      await wordFile([
        heading([new TextRun("Chapter One")]),
        new Paragraph("Before."),
        new Paragraph({ children: [image("A [small] map")] }),
        new Paragraph({ children: [new TextRun("Beside "), image(), new TextRun(" it.")] }),
        heading([image(), new TextRun("Chapter Two")]),
        new Paragraph("After."),
      ]),
    );
    expect(one!.title).toBe("Chapter One");
    expect(one!.body).toBe(
      "Before.\n\n![A small map](assets/from-word-1.png)\n\nBeside\n\n![](assets/from-word-2.png)\n\nit.",
    );
    expect(Object.keys(one!.pictures!)).toEqual([
      "assets/from-word-1.png",
      "assets/from-word-2.png",
    ]);
    expect(two).toMatchObject({
      title: "Chapter Two",
      body: "![](assets/from-word-3.png)\n\nAfter.",
    });
    const bytes = new Uint8Array(await one!.pictures!["assets/from-word-1.png"]!.arrayBuffer());
    expect([...bytes]).toEqual([...PNG]);
  });

  it("are saved with the project, and one that cannot be read is counted", async () => {
    const opened = await memoryApi.createProject("/memory", `Word ${crypto.randomUUID()}`);
    const book = opened.nodes.find((node) => node.kind === "book")!;
    const chapters = await readManuscriptFile(
      await wordFile([
        heading([new TextRun("Chapter One")]),
        new Paragraph({ children: [image("Kept")] }),
        new Paragraph({ children: [image("Lost")] }),
        new Paragraph("The end."),
      ]),
    );
    const added = await addImportedChapters(
      memoryApi,
      opened.path,
      { kind: "book", bookId: book.id },
      chapters,
      opened.nodes,
      async (file) => {
        if (file.name === "picture-2.png") throw new Error("Not a picture.");
        return "assets/harbor-1.png";
      },
    );
    const { body } = await memoryApi.readScene(opened.path, added.firstSceneId!);
    expect(body).toMatch(/^!\[Kept\]\(assets\/harbor-1\.png\)\s+The end\.$/);
    expect(added.lostPictures).toBe(1);
    expect(lostPicturesNote(0)).toBeNull();
    expect(lostPicturesNote(2)).toContain("2 pictures");
  });
});

describe("a returned Word file and the book's own pictures", () => {
  const map = "![Map](assets/map-1.png)";

  it("does not take a missing picture for an edit", () => {
    const body = `One.\n\n${map}\n\nTwo.`;
    const [plan] = planVersion(
      [{ id: "c", title: "Chapter One", scenes: [{ id: "s", title: "Scene 1", body }] }],
      [{ title: "Chapter One", body: "One.\n\nTwo, changed." }],
    );
    expect(plan!.scenes[0]!.after).toBe(`One.\n\n${map}\n\nTwo, changed.`);
  });

  it("finds its place when the words before it were rewritten or are gone", () => {
    expect(keepOwnPictures(`One.\n\n${map}\n\nTwo.`, "Uno.\n\nTwo.")).toBe(
      `Uno.\n\n${map}\n\nTwo.`,
    );
    expect(keepOwnPictures(`${map}\n\nOne.`, "One.")).toBe(`${map}\n\nOne.`);
    expect(keepOwnPictures(`One.\n\n${map}`, "")).toBe(map);
    expect(keepOwnPictures("One.", "One.\n\nTwo.")).toBe("One.\n\nTwo.");
  });
});
