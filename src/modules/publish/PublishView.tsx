import { useEffect, useRef, useState } from "react";
import { PreflightPanel } from "@/components/PreflightPanel";
import { StyleReportPanel } from "@/components/StyleReportPanel";
import { TopBar } from "@/components/TopBar";
import { BOOK_TYPEFACES } from "@/data/bookFonts";
import {
  emptyBookCompile,
  emptyCompile,
  matterFrom,
  normalizeCompile,
  type BookCompile,
  type CompileFile,
} from "@/data/compile";
import { applyPreset, optionsFor, presetById, type CompilePresetId } from "@/data/exportBook";
import { defaultBookId } from "@/data/importTarget";
import { INTERIOR_STYLES } from "@/data/interior";
import { PRINT_TRIMS } from "@/data/printBook";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { usePublish } from "@/state/publish";
import { CoverSize } from "./CoverSize";
import { PagePreview } from "./PagePreview";
import { PitchPanel } from "./PitchPanel";
import { ReadersPanel } from "./ReadersPanel";
import "./publish.css";

type Format = "pdf" | "epub" | "docx" | "md";

const FORMATS: { id: Format; name: string; detail: string }[] = [
  { id: "pdf", name: "PDF", detail: "Fixed pages, for printing or proofreading." },
  { id: "epub", name: "EPUB", detail: "For ebook stores and e-readers." },
  { id: "docx", name: "Word", detail: "For agents, editors and beta readers." },
  { id: "md", name: "Markdown", detail: "Plain text that any app can open." },
];

const GOALS: { id: CompilePresetId; name: string; detail: string; format: Format }[] = [
  {
    id: "submission",
    name: "Send to an agent or editor",
    detail: "Standard manuscript pages",
    format: "docx",
  },
  { id: "ebook", name: "Publish an ebook", detail: "Reflows to fit any screen", format: "epub" },
  { id: "print", name: "Print a paperback", detail: "6 × 9 in book pages", format: "pdf" },
];

export function PublishView() {
  const opened = useProject((state) => state.opened);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const exportBook = useProject((state) => state.exportBook);
  const picked = usePublish((state) => state.bookId);
  const [compile, setCompile] = useState<CompileFile | null>(null);
  const [format, setFormat] = useState<Format | null>(null);
  const [panel, setPanel] = useState<"check" | "style" | "readers" | "pitch" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const path = opened?.path ?? "";

  useEffect(() => {
    if (!path) return;
    let live = true;
    void projectApi()
      .then((api) => api.loadCompile(path))
      .catch(() => emptyCompile())
      .then((file) => {
        if (live) setCompile(file);
      });
    return () => {
      live = false;
    };
  }, [path]);

  const books = opened?.nodes.filter((node) => node.kind === "book") ?? [];
  const bookId =
    books.find((book) => book.id === picked)?.id ??
    (opened ? defaultBookId(opened.nodes, activeId) : null);
  const bookTitle = books.find((book) => book.id === bookId)?.title ?? "";
  if (!opened || !compile) return null;
  const book = (bookId ? compile.books[bookId] : null) ?? emptyBookCompile();
  const goal = GOALS.find((item) => item.id === book.preset);
  const chosen = format ?? goal?.format ?? "pdf";

  function change(next: BookCompile) {
    if (!compile || !bookId) return;
    setNote("");
    const file = { books: { ...compile.books, [bookId]: next } };
    setCompile(file);
    // One write at a time, so the last choice is the one that stays on disk.
    writes.current = writes.current
      .then(async () => (await projectApi()).writeCompile(path, normalizeCompile(file)))
      .catch((error: unknown) => setNote(`Could not save that choice. ${errorMessage(error)}`));
  }

  function choose(id: CompilePresetId, nextFormat: Format) {
    const preset = presetById(id);
    if (!preset) return;
    const applied = applyPreset(preset, { ...optionsFor(book), matter: matterFrom(book) });
    setFormat(nextFormat);
    change({
      ...book,
      preset: id,
      sceneBreaks: applied.sceneBreaks,
      chapterHeadings: applied.chapterHeadings,
      frontMatter: applied.frontMatter,
      page: applied.page ?? "letter",
      sceneBreakMark: applied.sceneBreakMark ?? "#",
      trim: id === "print" ? "6x9" : id === "submission" ? "" : book.trim,
    });
  }

  async function save() {
    if (!bookId) return;
    setBusy(true);
    setNote("");
    const done = await exportBook(bookId, chosen, optionsFor(book));
    setBusy(false);
    const name = FORMATS.find((item) => item.id === chosen)?.name ?? "file";
    if (done) setNote(`Saved the ${name} file.`);
  }

  const shaped = chosen === "pdf" || chosen === "epub";
  return (
    <div className="view publish">
      <TopBar>
        <span className="topbar-title">Publish</span>
        {books.length > 1 ? (
          <select
            aria-label="Book to publish"
            value={bookId ?? ""}
            onChange={(event) => {
              setPanel(null);
              setFormat(null);
              usePublish.setState({ bookId: event.target.value });
            }}
          >
            {books.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        ) : null}
        <span className="spacer" />
      </TopBar>
      {!bookId ? (
        <div className="view-body publish-panel">
          <p className="lede">Add a book in the binder first. Then you can publish it from here.</p>
        </div>
      ) : panel ? (
        <div className="view-body">
          <div className="publish-panel">
            {panel === "check" ? (
              <PreflightPanel bookId={bookId} onClose={() => setPanel(null)} />
            ) : panel === "pitch" ? (
              <PitchPanel
                key={bookId}
                path={path}
                bookId={bookId}
                book={book}
                problem={note}
                onChange={change}
                onClose={() => setPanel(null)}
              />
            ) : panel === "readers" ? (
              <ReadersPanel
                key={bookId}
                bookId={bookId}
                bookTitle={bookTitle}
                author={book.penName}
                onClose={() => setPanel(null)}
              />
            ) : (
              <StyleReportPanel bookId={bookId} onClose={() => setPanel(null)} />
            )}
          </div>
        </div>
      ) : (
        <div className="publish-columns">
          <div className="publish-choices">
            <h1>{bookTitle}</h1>
            <section aria-labelledby="publish-goal">
              <h2 id="publish-goal">What is it for?</h2>
              <div className="publish-goals">
                {GOALS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={book.preset === item.id}
                    onClick={() => choose(item.id, item.format)}
                  >
                    <strong>{item.name}</strong>
                    <span>{item.detail}</span>
                  </button>
                ))}
                <button type="button" onClick={() => setPanel("pitch")}>
                  <strong>Sell the book</strong>
                  <span>Write the blurb, the synopsis, and the query letter</span>
                </button>
                <button type="button" onClick={() => setPanel("readers")}>
                  <strong>Give to beta readers</strong>
                  <span>They comment in a browser, and it comes back to your margins</span>
                </button>
              </div>
            </section>
            <section aria-labelledby="publish-file">
              <h2 id="publish-file">File</h2>
              <div className="segmented" role="group" aria-label="File format">
                {FORMATS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={chosen === item.id}
                    onClick={() => {
                      setNote("");
                      setFormat(item.id);
                    }}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <p className="quiet">{FORMATS.find((item) => item.id === chosen)?.detail}</p>
              {chosen === "pdf" ? <PageSize book={book} onChange={change} /> : null}
              <label className="field">
                <span>Author name</span>
                <input
                  value={book.penName}
                  onChange={(event) => change({ ...book, penName: event.target.value })}
                />
              </label>
            </section>
            <section aria-labelledby="publish-look">
              <h2 id="publish-look">Look</h2>
              {shaped && (chosen === "epub" || book.trim) ? (
                <Look book={book} onChange={change} />
              ) : null}
              {(
                [
                  ["chapterHeadings", "Chapter headings"],
                  ["sceneBreaks", "Mark between scenes"],
                  ["frontMatter", "Title page"],
                  ["synopses", "Print chapter synopses"],
                  ...(chosen === "docx"
                    ? ([["noteComments", "Margin notes as Word comments"]] as const)
                    : []),
                ] as const
              ).map(([key, label]) => (
                <label className="publish-check" key={key}>
                  <input
                    type="checkbox"
                    checked={book[key] === true}
                    onChange={(event) =>
                      change({ ...book, preset: "", [key]: event.target.checked })
                    }
                  />
                  {label}
                </label>
              ))}
            </section>
            <FrontAndBack book={book} onChange={change} />
            {chosen === "pdf" && book.trim ? <CoverSize bookId={bookId} book={book} /> : null}
          </div>
          <div className="publish-result">
            <PagePreview path={path} bookId={bookId} book={book} format={chosen} />
          </div>
          <footer className="publish-foot">
            <button className="ghost" type="button" onClick={() => setPanel("check")}>
              Check before export
            </button>
            <button className="ghost" type="button" onClick={() => setPanel("style")}>
              Style report
            </button>
            <span className="spacer" />
            <span role="status">{note}</span>
            <button className="primary" type="button" disabled={busy} onClick={() => void save()}>
              {busy ? "Exporting…" : `Export ${FORMATS.find((item) => item.id === chosen)?.name}`}
            </button>
          </footer>
        </div>
      )}
    </div>
  );
}

interface FieldsProps {
  book: BookCompile;
  onChange: (book: BookCompile) => void;
}

function PageSize({ book, onChange }: FieldsProps) {
  return (
    <>
      <label className="field">
        <span>Page size</span>
        <select
          value={book.trim}
          onChange={(event) =>
            onChange({ ...book, trim: event.target.value as BookCompile["trim"] })
          }
        >
          <option value="">Manuscript, {book.page === "trade" ? "6 × 9 in" : "US Letter"}</option>
          {Object.entries(PRINT_TRIMS).map(([id, trim]) => (
            <option key={id} value={id}>
              Book, {trim.label}
            </option>
          ))}
          <option value="custom">Book, custom size</option>
        </select>
      </label>
      {book.trim === "custom" ? (
        <div className="publish-pair">
          <label className="field">
            <span>Width, inches</span>
            <input
              type="number"
              min={4}
              max={8.5}
              step={0.01}
              value={book.customWidth || ""}
              onChange={(event) => onChange({ ...book, customWidth: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            <span>Height, inches</span>
            <input
              type="number"
              min={6}
              max={11.5}
              step={0.01}
              value={book.customHeight || ""}
              onChange={(event) => onChange({ ...book, customHeight: Number(event.target.value) })}
            />
          </label>
        </div>
      ) : null}
      {book.trim ? (
        <label className="publish-check">
          <input
            type="checkbox"
            checked={book.bleed}
            onChange={(event) => onChange({ ...book, bleed: event.target.checked })}
          />
          Bleed (0.125 in), only for pages with pictures to the edge
        </label>
      ) : null}
    </>
  );
}

function Look({ book, onChange }: FieldsProps) {
  const interior = book.interior || "plain";
  return (
    <>
      <label className="field">
        <span>Page style</span>
        <select
          value={interior}
          onChange={(event) =>
            onChange({ ...book, interior: event.target.value as BookCompile["interior"] })
          }
        >
          {INTERIOR_STYLES.map((style) => (
            <option key={style.id} value={style.id}>
              {style.name}
            </option>
          ))}
        </select>
      </label>
      <p className="quiet">{INTERIOR_STYLES.find((style) => style.id === interior)?.detail}</p>
      <div className="publish-pair">
        {(
          [
            ["bodyFont", "Body font", "literata"],
            ["headingFont", "Heading font", "source-sans-3"],
          ] as const
        ).map(([key, label, fallback]) => (
          <label className="field" key={key}>
            <span>{label}</span>
            <select
              value={book[key] || fallback}
              onChange={(event) => onChange({ ...book, [key]: event.target.value })}
            >
              {BOOK_TYPEFACES.map((face) => (
                <option key={face.id} value={face.id}>
                  {face.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </>
  );
}

function FrontAndBack({ book, onChange }: FieldsProps) {
  return (
    <details className="publish-more">
      <summary>Front and back pages</summary>
      {(
        [
          ["dedication", "Dedication"],
          ["copyright", "Copyright"],
          ["acknowledgments", "Acknowledgments"],
          ["about", "About the author"],
          ["alsoBy", "Also by"],
        ] as const
      ).map(([key, label]) => (
        <label className="field" key={key}>
          <span>{label}</span>
          <textarea
            rows={3}
            value={book[key]}
            onChange={(event) => onChange({ ...book, [key]: event.target.value })}
          />
        </label>
      ))}
    </details>
  );
}
