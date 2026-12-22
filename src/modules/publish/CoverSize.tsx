import { useState } from "react";
import type { BookCompile } from "@/data/compile";
import {
  COVER_PAPERS,
  coverGuidePdf,
  coverSize,
  pdfPageCount,
  type CoverPaper,
} from "@/data/coverSize";
import { bookToPdf, optionsFor } from "@/data/exportBook";
import { PRINT_TRIMS } from "@/data/printBook";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { readWholeBook } from "@/state/pictures";
import { useProject } from "@/state/project";

/** Works out the full cover, spine included, for a printer such as KDP. */
export function CoverSize({ bookId, book }: { bookId: string; book: BookCompile }) {
  const [pages, setPages] = useState("");
  const [paper, setPaper] = useState<CoverPaper>("white");
  const [bleed, setBleed] = useState(true);
  const [note, setNote] = useState("");
  const trim =
    book.trim === "custom"
      ? { width: book.customWidth, height: book.customHeight }
      : book.trim
        ? PRINT_TRIMS[book.trim]
        : null;
  const cover = trim
    ? coverSize({
        paper,
        pageCount: Number(pages),
        trimWidthIn: trim.width,
        trimHeightIn: trim.height,
        bleed,
      })
    : null;

  async function countPages() {
    const opened = useProject.getState().opened;
    if (!opened) return;
    setNote("Counting pages…");
    try {
      const text = await readWholeBook(opened.path, bookId);
      setPages(String(await pdfPageCount(await bookToPdf(text, optionsFor(book)))));
      setNote("");
    } catch (error) {
      setNote(`Could not count the pages. ${errorMessage(error)}`);
    }
  }

  async function saveGuide() {
    if (!cover) return;
    try {
      const bytes = await coverGuidePdf(cover);
      const api = await projectApi();
      const dest = await api.pickSave("cover-guide.pdf");
      if (!dest) return;
      await api.writeExportFile(dest, bytes);
      setNote("Saved the cover guide.");
    } catch (error) {
      setNote(`Could not save the cover guide. ${errorMessage(error)}`);
    }
  }

  return (
    <details className="publish-more">
      <summary>Cover size</summary>
      <label className="field">
        <span>Paper</span>
        <select
          aria-label="Cover paper"
          value={paper}
          onChange={(event) => setPaper(event.target.value as CoverPaper)}
        >
          {COVER_PAPERS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Page count</span>
        <input
          aria-label="Cover page count"
          type="number"
          min={1}
          value={pages}
          onChange={(event) => setPages(event.target.value)}
        />
      </label>
      <label className="publish-check">
        <input
          type="checkbox"
          checked={bleed}
          onChange={(event) => setBleed(event.target.checked)}
        />
        Cover bleed (0.125 in)
      </label>
      {cover ? (
        <p className="quiet">
          Spine {cover.spineIn.toFixed(3)} in ({cover.spineMm.toFixed(2)} mm, {cover.spinePx} px).
          Full cover {cover.widthIn.toFixed(3)} × {cover.heightIn.toFixed(3)} in (
          {cover.widthMm.toFixed(1)} × {cover.heightMm.toFixed(1)} mm, {cover.widthPx} ×{" "}
          {cover.heightPx} px at 300 dpi).
          {cover.spineText ? " Spine text is allowed." : " Fewer than 79 pages, so no spine text."}
        </p>
      ) : (
        <p className="quiet">Enter a page count, or let Joy count the pages of the print PDF.</p>
      )}
      <div className="actions">
        <button className="ghost" type="button" onClick={() => void countPages()}>
          Count the pages
        </button>
        <button className="ghost" type="button" disabled={!cover} onClick={() => void saveGuide()}>
          Save cover guide
        </button>
      </div>
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </details>
  );
}
