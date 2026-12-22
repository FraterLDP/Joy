import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import type { BookCompile } from "@/data/compile";
import { bookToPdf, epubChapter, openingOf, optionsFor } from "@/data/exportBook";
import type { PrintSheet } from "@/data/printBook";
import { errorMessage } from "@/lib/message";
import { readWholeBook } from "@/state/pictures";

type Options = ReturnType<typeof optionsFor>;

interface Drawn {
  pdf: PDFDocumentProxy;
  sheets: PrintSheet[];
}

/** Facing pages lie together: 1 alone on the right, then 2 and 3, then 4 and 5. */
function leftOf(page: number): number {
  return page - (page % 2);
}

/** The book lying open, drawn from the same file an export makes, or a chapter of the ebook. */
export function SpreadPreview({
  path,
  bookId,
  book,
}: {
  path: string;
  bookId: string;
  book: BookCompile;
}) {
  const [mode, setMode] = useState<"print" | "ebook">("print");
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [ebook, setEbook] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState("");
  const shape = JSON.stringify(optionsFor(book));

  useEffect(() => {
    let live = true;
    // Waits for a pause, so a size being typed does not draw a book per digit.
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const text = openingOf(await readWholeBook(path, bookId));
          if (!live) return;
          const written = text.chapters.some((chapter) =>
            chapter.scenes.some((scene) => scene.body.trim()),
          );
          setEmpty(!written);
          if (!written) return;
          const options = JSON.parse(shape) as Options;
          if (mode === "ebook") {
            setEbook(epubChapter(text, options));
          } else {
            let sheets: PrintSheet[] = [];
            const bytes = await bookToPdf(text, options, (layout) => (sheets = layout.sheets));
            const { openPdf } = await import("@/lib/pdf");
            if (!live) return;
            const pdf = await openPdf(bytes);
            if (!live) {
              void pdf.loadingTask.destroy();
              return;
            }
            setDrawn({ pdf, sheets });
          }
          setError("");
        } catch (failure) {
          if (live) setError(errorMessage(failure));
        }
      })();
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [path, bookId, shape, mode]);

  useEffect(
    () => () => {
      void drawn?.pdf.loadingTask.destroy();
    },
    [drawn],
  );

  if (empty) {
    return <p className="quiet">This book has no words yet. Its pages will show here.</p>;
  }
  const sheets = drawn?.sheets ?? [];
  const opens = sheets.flatMap((sheet, index) =>
    sheet.kind === "opener" ? [{ page: index + 1, title: sheet.title, part: sheet.part }] : [],
  );
  // Opens on the first chapter, where most of the choices show.
  const start = leftOf(opens.find((item) => item.part === "chapter")?.page ?? 1);
  const at = Math.min(left ?? start, leftOf(sheets.length));
  const pages = [at, at + 1].filter((page) => page >= 1 && page <= sheets.length);
  const here = opens.filter((item) => item.page <= at + 1).at(-1);
  return (
    <div className="spread">
      <div className="spread-bar">
        <div className="segmented" role="group" aria-label="Preview">
          {(["print", "ebook"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
            >
              {item === "print" ? "Printed pages" : "Ebook"}
            </button>
          ))}
        </div>
        {mode === "print" && drawn ? (
          <select
            aria-label="Go to"
            value={here?.page ?? ""}
            onChange={(event) => setLeft(leftOf(Number(event.target.value)))}
          >
            {opens.map((item) => (
              <option key={item.page} value={item.page}>
                {item.part === "title" ? "Title page" : item.title || `Page ${item.page}`}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {error ? (
        <p className="banner" role="alert">
          The preview could not be drawn. {error}
        </p>
      ) : null}
      {mode === "ebook" ? (
        ebook ? (
          <>
            <iframe className="ebook-page" title="Ebook preview" sandbox="" srcDoc={ebook} />
            <p className="quiet">
              An e-reader sets its own page breaks, and the reader can change the size.
            </p>
          </>
        ) : null
      ) : drawn ? (
        <>
          <div className="spread-pages">
            <div>{pages.includes(at) ? <Page pdf={drawn.pdf} page={at} /> : null}</div>
            <div>{pages.includes(at + 1) ? <Page pdf={drawn.pdf} page={at + 1} /> : null}</div>
          </div>
          <div className="actions">
            <button
              className="ghost"
              type="button"
              disabled={at <= 0}
              onClick={() => setLeft(at - 2)}
            >
              Previous
            </button>
            <span role="status">
              {pages.length > 1 ? `Pages ${pages.join(" and ")}` : `Page ${pages[0]}`} of the first{" "}
              {sheets.length}
            </span>
            <button
              className="ghost"
              type="button"
              disabled={at + 1 >= sheets.length}
              onClick={() => setLeft(at + 2)}
            >
              Next
            </button>
          </div>
        </>
      ) : (
        <p className="quiet" role="status">
          Drawing the first pages…
        </p>
      )}
    </div>
  );
}

function Page({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let live = true;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    void (async () => {
      const sheet = await pdf.getPage(page);
      if (!live) return;
      const base = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: 900 / base.width });
      // Drawn aside first, so a change does not flash an empty page.
      const aside = document.createElement("canvas");
      aside.width = viewport.width;
      aside.height = viewport.height;
      task = sheet.render({ canvas: aside, viewport });
      await task.promise;
      if (!live) return;
      target.width = aside.width;
      target.height = aside.height;
      target.getContext("2d")?.drawImage(aside, 0, 0);
    })().catch(() => undefined);
    return () => {
      live = false;
      task?.cancel();
    };
  }, [pdf, page]);
  return <canvas ref={canvas} role="img" aria-label={`Page ${page}`} />;
}
