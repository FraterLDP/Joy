import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import type { BookCompile } from "@/data/compile";
import {
  bookToPdf,
  onlyChapter,
  openingOf,
  optionsFor,
  type ExportFormat,
} from "@/data/exportBook";
import { errorMessage } from "@/lib/message";
import { readWholeBook } from "@/state/pictures";

/** Real pages, drawn from the same PDF the export makes, for the first part of the book. */
export function PagePreview({
  path,
  bookId,
  book,
  format,
  script = false,
  only,
}: {
  path: string;
  bookId: string;
  book: BookCompile;
  format: ExportFormat;
  script?: boolean;
  /** One story of a collection, counted from 0. */
  only?: number;
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<"working" | "ready" | "empty">("working");
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const shape = JSON.stringify(optionsFor(format === "docx" ? { ...book, trim: "" } : book));

  useEffect(() => {
    let live = true;
    // Waits for a pause in typing, so a long title does not draw a book per letter.
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const whole = await readWholeBook(path, bookId);
          const chosen = only === undefined ? whole : onlyChapter(whole, only);
          // A script is counted in pages, so all of them are drawn.
          const text = script ? chosen : openingOf(chosen);
          if (!text.chapters.some((chapter) => chapter.scenes.some((scene) => scene.body.trim()))) {
            if (live) setState("empty");
            return;
          }
          const options = JSON.parse(shape) as ReturnType<typeof optionsFor>;
          const bytes = script
            ? await (await import("@/data/scriptPdf")).scriptToPdf(text, options)
            : await bookToPdf(text, options);
          if (!live) return;
          const { openPdf } = await import("@/lib/pdf");
          const next = await openPdf(bytes);
          if (!live) {
            void next.loadingTask.destroy();
            return;
          }
          setPdf(next);
          setPage((current) => Math.min(current, next.numPages));
          setError("");
          setState("ready");
        } catch (failure) {
          if (live) setError(errorMessage(failure));
        }
      })();
    }, 350);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [path, bookId, shape, script, only]);

  useEffect(
    () => () => {
      void pdf?.loadingTask.destroy();
    },
    [pdf],
  );

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    const target = canvas.current;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let live = true;
    void (async () => {
      const sheet = await pdf.getPage(page);
      if (!live) return;
      const base = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: 900 / base.width });
      target.width = viewport.width;
      target.height = viewport.height;
      task = sheet.render({ canvas: target, viewport });
      await task.promise;
    })().catch(() => undefined);
    return () => {
      live = false;
      task?.cancel();
    };
  }, [pdf, page]);

  if (error) {
    return (
      <p className="quiet" role="status">
        The preview could not be drawn. {error}
      </p>
    );
  }
  if (state === "empty") {
    return <p className="quiet">This book has no words yet. Its pages will show here.</p>;
  }
  return (
    <figure className="publish-preview">
      {pdf ? (
        <canvas ref={canvas} role="img" aria-label={`Preview of page ${page}`} />
      ) : (
        <p className="quiet" role="status">
          Drawing the first pages…
        </p>
      )}
      {pdf ? (
        <figcaption>
          <div className="actions">
            <button
              className="ghost"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {script ? "" : "the first "}
              {pdf.numPages}
            </span>
            <button
              className="ghost"
              type="button"
              disabled={page >= pdf.numPages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
          </div>
          {script ? (
            <p className="quiet">
              {pdf.numPages - 1 === 1 ? "1 script page" : `${pdf.numPages - 1} script pages`}, about{" "}
              {pdf.numPages - 1 === 1 ? "1 minute" : `${pdf.numPages - 1} minutes`} on screen.
              {format === "pdf" ? "" : " The program that opens the file sets its own pages."}
            </p>
          ) : format === "pdf" ? null : (
            <p className="quiet">
              {format === "epub"
                ? "Shown as printed pages. An e-reader sets its own page breaks and text size."
                : format === "docx"
                  ? "Shown as a manuscript PDF. Word may break the pages differently."
                  : "Shown as printed pages. A Markdown file is plain text."}
            </p>
          )}
        </figcaption>
      ) : null}
    </figure>
  );
}
