import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Paperback cover size from KDP's "Create a Paperback Cover", help topic G201953020,
 * read 15 Dec 2026. The page is kdp.amazon.com/en_US/help/topic/G201953020.
 *
 * Cover width = bleed + back width + spine + front width + bleed.
 * Cover height = bleed + trim height + bleed.
 * KDP says every cover has 0.125 in (3.2 mm) of bleed.
 *
 * Spine, black and white: white paper page count × 0.002252 in (0.0572 mm);
 * cream paper × 0.0025 in (0.0635 mm).
 * Spine, color: premium color × 0.002347 in (0.0596 mm);
 * standard color × 0.002252 in (0.0572 mm).
 * Spine text needs at least 79 pages.
 */
export const COVER_BLEED_IN = 0.125;
export const COVER_DPI = 300;
export const SPINE_TEXT_PAGES = 79;

export const COVER_PAPERS = [
  { id: "white", name: "White", perPageIn: 0.002252 },
  { id: "cream", name: "Cream", perPageIn: 0.0025 },
  { id: "premium-color", name: "Premium color", perPageIn: 0.002347 },
  { id: "standard-color", name: "Standard color", perPageIn: 0.002252 },
] as const;

export type CoverPaper = (typeof COVER_PAPERS)[number]["id"];

export interface CoverSize {
  paper: CoverPaper;
  pageCount: number;
  trimWidthIn: number;
  trimHeightIn: number;
  bleedIn: number;
  spineIn: number;
  widthIn: number;
  heightIn: number;
  spineMm: number;
  widthMm: number;
  heightMm: number;
  spinePx: number;
  widthPx: number;
  heightPx: number;
  spineText: boolean;
}

export function coverSize(input: {
  paper: CoverPaper;
  pageCount: number;
  trimWidthIn: number;
  trimHeightIn: number;
  bleed: boolean;
}): CoverSize | null {
  const paper = COVER_PAPERS.find((item) => item.id === input.paper);
  const pages = Math.round(input.pageCount);
  if (!paper || !Number.isFinite(pages) || pages < 1) return null;
  if (!Number.isFinite(input.trimWidthIn) || !Number.isFinite(input.trimHeightIn)) return null;
  if (input.trimWidthIn <= 0 || input.trimHeightIn <= 0) return null;
  const bleedIn = input.bleed ? COVER_BLEED_IN : 0;
  const spineIn = pages * paper.perPageIn;
  const widthIn = bleedIn + input.trimWidthIn + spineIn + input.trimWidthIn + bleedIn;
  const heightIn = bleedIn + input.trimHeightIn + bleedIn;
  return {
    paper: paper.id,
    pageCount: pages,
    trimWidthIn: input.trimWidthIn,
    trimHeightIn: input.trimHeightIn,
    bleedIn,
    spineIn,
    widthIn,
    heightIn,
    spineMm: spineIn * 25.4,
    widthMm: widthIn * 25.4,
    heightMm: heightIn * 25.4,
    spinePx: Math.round(spineIn * COVER_DPI),
    widthPx: Math.round(widthIn * COVER_DPI),
    heightPx: Math.round(heightIn * COVER_DPI),
    spineText: pages >= SPINE_TEXT_PAGES,
  };
}

/** Page count of a PDF already built, including a print PDF. */
export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  return (await PDFDocument.load(bytes)).getPageCount();
}

/** A plain full-wrap outline: back, spine, and front. Not a designed cover. */
export async function coverGuidePdf(size: CoverSize): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const width = size.widthIn * 72;
  const height = size.heightIn * 72;
  const page = doc.addPage([width, height]);
  const bleed = size.bleedIn * 72;
  const trimW = size.trimWidthIn * 72;
  const spine = size.spineIn * 72;
  const backX = bleed;
  const spineX = backX + trimW;
  const frontX = spineX + spine;
  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    borderColor: rgb(0.2, 0.2, 0.2),
    borderWidth: 0.5,
  });
  for (const box of [
    { x: backX, label: "Back" },
    { x: spineX, label: "Spine", width: spine },
    { x: frontX, label: "Front" },
  ]) {
    const boxWidth = box.width ?? trimW;
    page.drawRectangle({
      x: box.x,
      y: bleed,
      width: boxWidth,
      height: size.trimHeightIn * 72,
      borderColor: rgb(0.15, 0.15, 0.15),
      borderWidth: 0.6,
    });
    if (boxWidth > 36) {
      page.drawText(box.label, { x: box.x + 8, y: height / 2, font, size: 10 });
    }
  }
  const note = `${size.widthIn.toFixed(3)} × ${size.heightIn.toFixed(3)} in, spine ${size.spineIn.toFixed(3)} in`;
  page.drawText(note, { x: 8, y: 10, font, size: 8 });
  return doc.save();
}
