import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, type PDFFont } from "pdf-lib";
import { bookFontData, type BookFontFace } from "./bookFonts";
import type { ExportFormat, ManuscriptOptions } from "./exportBook";
import { runsText, type ProseRun } from "./manuscriptText";
import {
  scriptPages,
  scriptScenes,
  toFinalDraft,
  toFountain,
  withActs,
  type ScriptOptions,
} from "./screenplay";
import type { BookExport } from "./types";

const SIZE = 12;
/** Ten characters to the inch, and six lines. */
const COLUMN = 7.2;
const LINE = 12;
const LEFT = 108;
const TOP = 792 - 72 - SIZE;

const optionsOf = (options: ManuscriptOptions): ScriptOptions => ({
  author: options.penName,
  contact: options.contact ?? "",
  acts: options.acts === true,
});

export async function scriptFile(
  book: BookExport,
  format: ExportFormat,
  options: ManuscriptOptions,
): Promise<Uint8Array> {
  const chosen = optionsOf(options);
  if (format === "fdx") return new TextEncoder().encode(toFinalDraft(book, chosen));
  if (format === "fountain") return new TextEncoder().encode(toFountain(book, chosen));
  return scriptToPdf(book, options);
}

/** A script on US Letter pages in 12-point Courier, with a title page. */
export async function scriptToPdf(
  book: BookExport,
  options: ManuscriptOptions,
): Promise<Uint8Array> {
  const { author, contact, acts } = optionsOf(options);
  const document = await PDFDocument.create();
  document.setTitle(book.title);
  if (author.trim()) document.setAuthor(author.trim());
  document.registerFontkit(fontkit);
  const faces = new Map<BookFontFace, { font: PDFFont; known: Set<number> }>();
  const face = async (name: BookFontFace) => {
    const font = await document.embedFont(bookFontData("courier-prime", name), { subset: true });
    faces.set(name, { font, known: new Set(font.getCharacterSet()) });
  };
  for (const name of ["400", "400i", "700", "700i"] as const) await face(name);

  const draw = (
    page: ReturnType<typeof document.addPage>,
    runs: ProseRun[],
    x: number,
    y: number,
  ) => {
    let at = x;
    for (const run of runs) {
      const text = run.text.normalize("NFC").replaceAll("\t", " ").replaceAll("\u00a0", " ");
      if (!text) continue;
      const name = `${run.bold ? "700" : "400"}${run.italic ? "i" : ""}` as BookFontFace;
      const { font, known } = faces.get(name)!;
      const missing = Array.from(text).find((char) => !known.has(char.codePointAt(0)!));
      if (missing) {
        throw new Error(
          `The script font cannot display “${missing}”. Export as Final Draft or Fountain to keep that character.`,
        );
      }
      page.drawText(text, { x: at, y, font, size: SIZE });
      const width = Array.from(text).length * COLUMN;
      const rule = (height: number) =>
        page.drawLine({
          start: { x: at, y: height },
          end: { x: at + width, y: height },
          thickness: 0.6,
        });
      if (run.underline) rule(y - 2);
      if (run.strike) rule(y + 3.5);
      at += width;
    }
  };
  const plain = (text: string): ProseRun[] => [{ text, bold: false, italic: false }];
  const middle = (text: string) => 306 - (Array.from(text).length * COLUMN) / 2;

  const cover = document.addPage([612, 792]);
  const lines = [
    book.title.toUpperCase(),
    ...(author.trim() ? ["", "Written by", "", author.trim()] : []),
  ];
  lines.forEach((line, row) => draw(cover, plain(line), middle(line), 500 - row * LINE));
  const reach = contact.trim().split("\n").slice(0, 8);
  reach.forEach((line, row) =>
    draw(cover, plain(line.trim()), LEFT, 72 + (reach.length - 1 - row) * LINE),
  );

  const pages = scriptPages(acts ? withActs(book) : scriptScenes(book));
  pages.forEach((rows, index) => {
    const page = document.addPage([612, 792]);
    // The first page of a script carries no number.
    if (index > 0) {
      const number = `${index + 1}.`;
      draw(page, plain(number), 540 - number.length * COLUMN, 792 - 48);
    }
    rows.forEach((row, line) => {
      const text = runsText(row.runs);
      if (!text) return;
      const width = Array.from(text).length * COLUMN;
      const x =
        row.at === "right"
          ? 540 - width
          : row.at === "center"
            ? LEFT + (60 * COLUMN - width) / 2
            : LEFT + row.at * COLUMN;
      draw(page, row.runs, x, TOP - line * LINE);
    });
  });
  return document.save();
}
