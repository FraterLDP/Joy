import StarterKit from "@tiptap/starter-kit";
import { MarkdownManager } from "@tiptap/markdown";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { decodeBase64 } from "@/lib/base64";
import { bookToDocx, bookToEpub, bookToPdf, defaultManuscript } from "./exportBook";
import { plainProse, readProse } from "./manuscriptText";
import { PictureNode } from "./pictureNode";
import { picturesIn, readPicture, withoutPictures } from "./pictures";
import { layoutPrint } from "./printBook";
import { SafeParagraph } from "./safeParagraph";
import { countWords } from "./words";

const png = decodeBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
);
const src = "assets/map-1a2b.png";
const body = `Before the storm.\n\n![The harbor](${src})\n\nAfter it.`;
const book = (picture = readPicture(png)!) => ({
  title: "Harbor",
  chapters: [{ title: "One", synopsis: "", scenes: [{ title: "", body }] }],
  pictures: { [src]: picture },
});

describe("pictures in a scene", () => {
  it.each([body, `Words ![x](${src}) and more.`, "![](https://example.com/a.png)"])(
    "survive the writing page: %s",
    (text) => {
      const manager = new MarkdownManager({
        extensions: [
          StarterKit.configure({ link: false, paragraph: false }),
          SafeParagraph,
          PictureNode,
        ],
      });
      expect(manager.serialize(manager.parse(text))).toBe(text);
    },
  );

  it("are found, and are not counted as words", () => {
    expect(picturesIn(`${body} ![no](../../secret.png)`)).toEqual([src]);
    expect(countWords(withoutPictures(body))).toBe(5);
    expect(countWords(body)).toBe(5);
    expect(plainProse(body)).toBe("Before the storm.\n\nAfter it.");
    expect(readProse(`One ![x](${src}) two.`).map((block) => block.kind)).toEqual([
      "paragraph",
      "image",
      "paragraph",
    ]);
  });

  it("go into the EPUB, Word, and PDF files", async () => {
    const epub = await JSZip.loadAsync(bookToEpub(book()));
    const names = Object.keys(epub.files);
    expect(names).toContain(`OEBPS/${src}`);
    expect(await epub.file("OEBPS/chapter-1.xhtml")!.async("string")).toContain(
      `<img src="${src}" alt="The harbor"/>`,
    );
    expect(await epub.file("OEBPS/content.opf")!.async("string")).toContain("image/png");
    const word = await JSZip.loadAsync(await bookToDocx(book()));
    expect(Object.keys(word.files).some((name) => /word\/media\/.+\.png/.test(name))).toBe(true);
    const print = { ...defaultManuscript, print: { trim: "6x9" as const } };
    const pdf = new TextDecoder("latin1").decode(await bookToPdf(book(), print));
    expect(pdf).toContain("/Subtype /Image");
    await expect(bookToPdf(book())).resolves.toBeInstanceOf(Uint8Array);
  });

  it("keep to one page in print, and never run off it", () => {
    const tall = { ...readPicture(png)!, width: 900, height: 9000 };
    const long = book(tall);
    long.chapters[0]!.scenes[0]!.body = `${"Rain fell on the roof all night long. ".repeat(60)}\n\n${body}`;
    const layout = layoutPrint(
      long,
      { ...defaultManuscript, sceneBreaks: true, print: { trim: "5x8" } },
      (text, size) => text.length * size * 0.5,
    );
    const room = (layout.recto.top - layout.recto.bottom) as number;
    const held = layout.sheets.filter((sheet) => sheet.lines.some((line) => line.picture));
    expect(held).toHaveLength(1);
    expect(held[0]!.lines.find((line) => line.picture)!.picture!.height).toBeLessThan(room);
    const all = layout.sheets.flatMap((sheet) => sheet.lines.map((line) => line.text)).join(" ");
    expect(all).toContain("After it.");
  });
});
