import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { bookToPdf } from "./exportBook";
import { coverGuidePdf, coverSize, pdfPageCount } from "./coverSize";

describe("cover size", () => {
  it("uses KDP's white-paper spine and full-wrap size", () => {
    const size = coverSize({
      paper: "white",
      pageCount: 200,
      trimWidthIn: 6,
      trimHeightIn: 9,
      bleed: true,
    });
    expect(size).toBeTruthy();
    expect(size!.spineIn).toBeCloseTo(200 * 0.002252, 6);
    expect(size!.widthIn).toBeCloseTo(0.125 + 6 + size!.spineIn + 6 + 0.125, 6);
    expect(size!.heightIn).toBeCloseTo(9.25, 6);
    expect(size!.spineMm).toBeCloseTo(size!.spineIn * 25.4, 4);
    expect(size!.widthPx).toBe(Math.round(size!.widthIn * 300));
    expect(size!.spineText).toBe(true);
  });

  it("uses the cream and color factors and withholds spine text under 79 pages", () => {
    const cream = coverSize({
      paper: "cream",
      pageCount: 40,
      trimWidthIn: 5,
      trimHeightIn: 8,
      bleed: true,
    });
    expect(cream!.spineIn).toBeCloseTo(40 * 0.0025, 6);
    expect(cream!.spineText).toBe(false);
    const color = coverSize({
      paper: "premium-color",
      pageCount: 100,
      trimWidthIn: 5.5,
      trimHeightIn: 8.5,
      bleed: false,
    });
    expect(color!.bleedIn).toBe(0);
    expect(color!.spineIn).toBeCloseTo(100 * 0.002347, 6);
    expect(color!.heightIn).toBeCloseTo(8.5, 6);
  });

  it("counts print pages and writes a one-page guide", async () => {
    const pages = await pdfPageCount(
      await bookToPdf(
        {
          title: "Lantern",
          chapters: [
            {
              title: "One",
              synopsis: "",
              scenes: [{ title: "Harbor", body: "The harbor was quiet. ".repeat(80) }],
            },
          ],
        },
        {
          penName: "",
          sceneBreaks: false,
          chapterHeadings: true,
          frontMatter: false,
          print: { trim: "5x8" },
        },
      ),
    );
    expect(pages).toBeGreaterThan(0);
    const size = coverSize({
      paper: "white",
      pageCount: pages!,
      trimWidthIn: 5,
      trimHeightIn: 8,
      bleed: true,
    })!;
    const pdf = await PDFDocument.load(await coverGuidePdf(size));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(size.widthIn * 72, 1);
  });
});
