import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { BOOK_LOOKS } from "./bookDesign";
import { bookToPdf } from "./exportBook";

const words = Array.from({ length: 900 }, (_, index) => `w${index}x`);

async function printed(pdf: Uint8Array): Promise<string> {
  const file = await getDocument({ data: pdf }).promise;
  let text = "";
  for (let page = 1; page <= file.numPages; page += 1) {
    const content = await (await file.getPage(page)).getTextContent();
    text += `${content.items.map((item) => ("str" in item ? item.str : "")).join("")} `;
  }
  return text;
}

describe("the printed book", () => {
  for (const trim of ["5x8", "5.25x8", "5.5x8.5", "6x9", "custom"] as const) {
    it(`prints every word at ${trim}`, async () => {
      for (const interior of ["plain", "compact", "novel", "large"] as const) {
        const pdf = await bookToPdf(
          {
            title: "Lantern",
            chapters: [
              { title: "One", synopsis: "", scenes: [{ title: "", body: words.join(" ") }] },
            ],
          },
          {
            penName: "",
            sceneBreaks: true,
            chapterHeadings: true,
            frontMatter: false,
            print: { trim, widthIn: 5.5, heightIn: 8.25 },
            interior,
          },
        );
        const text = await printed(pdf);
        expect(words.filter((word) => !text.includes(word))).toEqual([]);
      }
    });
  }

  for (const look of BOOK_LOOKS) {
    it(`prints every word in the ${look.name} look`, async () => {
      const body = Array.from({ length: 30 }, (_, at) =>
        words.slice(at * 30, at * 30 + 30).join(" "),
      ).join("\n\n");
      const chapter = (title: string, part: string) => ({
        title,
        synopsis: "",
        scenes: [{ title: "", body: part }],
      });
      const pdf = await bookToPdf(
        { title: "Lantern", chapters: [chapter("One", body), chapter("Two", "Theend.")] },
        {
          penName: "A. Writer",
          sceneBreaks: true,
          chapterHeadings: true,
          frontMatter: true,
          print: { trim: "5x8" },
          design: look.design,
          bodyFont: look.bodyFont,
          headingFont: look.headingFont,
        },
      );
      const text = (await printed(pdf)).toLowerCase();
      expect([...words, "theend"].filter((word) => !text.includes(word))).toEqual([]);
    });
  }
});
