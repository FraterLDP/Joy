import { useState } from "react";
import { PreflightPanel } from "@/components/PreflightPanel";
import { StyleReportPanel } from "@/components/StyleReportPanel";
import { TopBar } from "@/components/TopBar";
import { matchingLook } from "@/data/bookDesign";
import { DEFAULT_BODY_FONT, DEFAULT_HEADING_FONT, resolveBookFont } from "@/data/bookFonts";
import { matterFrom, type BookCompile } from "@/data/compile";
import {
  applyPreset,
  optionsFor,
  presetById,
  type CompilePresetId,
  type ExportFormat,
} from "@/data/exportBook";
import { PRINT_TRIMS } from "@/data/printBook";
import { useForm } from "@/state/form";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { BookSelect } from "./BookSelect";
import { CoverSize } from "./CoverSize";
import { FrontAndBack } from "./FrontAndBack";
import { PagePreview } from "./PagePreview";
import { PitchPanel } from "./PitchPanel";
import { ReadersPanel } from "./ReadersPanel";
import { useBookCompile } from "./useBookCompile";
import "./publish.css";

type Format = ExportFormat;

const FORMATS: { id: Format; name: string; detail: string }[] = [
  { id: "pdf", name: "PDF", detail: "Fixed pages, for printing or proofreading." },
  { id: "epub", name: "EPUB", detail: "For ebook stores and e-readers." },
  { id: "docx", name: "Word", detail: "For agents, editors and beta readers." },
  { id: "md", name: "Markdown", detail: "Plain text that any app can open." },
];

const SCRIPT_FORMATS: typeof FORMATS = [
  { id: "pdf", name: "PDF", detail: "Script pages, for readers, managers and contests." },
  { id: "fdx", name: "Final Draft", detail: "For production, and for anyone who works in it." },
  { id: "fountain", name: "Fountain", detail: "Plain text that most script programs can open." },
];

const GOALS: { id: CompilePresetId; name: string; detail: string; format: Format }[] = [
  {
    id: "submission",
    name: "Send to an agent or editor",
    detail: "Standard manuscript pages",
    format: "docx",
  },
  { id: "ebook", name: "Publish an ebook", detail: "Reflows to fit any screen", format: "epub" },
  { id: "print", name: "Print a paperback", detail: "Designed book pages", format: "pdf" },
];

export function PublishView() {
  const exportBook = useProject((state) => state.exportBook);
  const { ready, path, books, bookId, title, book, change, note, setNote } = useBookCompile();
  const [format, setFormat] = useState<Format | null>(null);
  const [panel, setPanel] = useState<"check" | "style" | "readers" | "pitch" | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm();
  const [story, setStory] = useState("");
  const stories = useProject((state) => state.opened?.nodes)?.filter(
    (node) => node.kind === "chapter" && node.parentId === bookId,
  );
  if (!ready) return null;
  const script = form.id === "script";
  const formats = script ? SCRIPT_FORMATS : FORMATS;
  const picked =
    form.id === "stories"
      ? [...(stories ?? [])]
          .sort((a, b) => a.order - b.order)
          .findIndex((node) => node.id === story)
      : -1;
  const only = picked < 0 ? undefined : picked;
  const goal = GOALS.find((item) => item.id === book.preset);
  const wanted = format ?? goal?.format ?? "pdf";
  const chosen = formats.some((item) => item.id === wanted) ? wanted : "pdf";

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
      // A manuscript has its own page. The size chosen in Page Design is still there afterwards.
      trim: id === "print" ? book.trim || "6x9" : id === "submission" ? "" : book.trim,
    });
  }

  async function save() {
    if (!bookId) return;
    setBusy(true);
    setNote("");
    const done = await exportBook(bookId, chosen, optionsFor(book), only);
    setBusy(false);
    const name = formats.find((item) => item.id === chosen)?.name ?? "file";
    if (done) setNote(`Saved the ${name} file.`);
  }

  const shaped = chosen === "pdf" || chosen === "epub";
  return (
    <div className="view publish">
      <TopBar>
        <span className="topbar-title">Publish</span>
        <BookSelect
          label="Book to publish"
          books={books}
          bookId={bookId}
          onPick={() => {
            setPanel(null);
            setFormat(null);
          }}
        />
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
                bookTitle={title}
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
            <h1>{title}</h1>
            <section aria-labelledby="publish-goal">
              <h2 id="publish-goal">What is it for?</h2>
              {form.id === "stories" ? (
                <label className="field">
                  <span>What to send</span>
                  <select value={story} onChange={(event) => setStory(event.target.value)}>
                    <option value="">The whole collection</option>
                    {[...(stories ?? [])]
                      .sort((a, b) => a.order - b.order)
                      .map((node) => (
                        <option key={node.id} value={node.id}>
                          {node.title}
                        </option>
                      ))}
                  </select>
                </label>
              ) : null}
              <div className="publish-goals">
                {(script ? [] : GOALS).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={book.preset === item.id}
                    onClick={() => choose(item.id, item.format)}
                  >
                    <strong>
                      {item.id === "submission" && form.id === "stories"
                        ? "Send to a magazine"
                        : item.name}
                    </strong>
                    <span>{item.detail}</span>
                  </button>
                ))}
                <button type="button" onClick={() => setPanel("pitch")}>
                  <strong>
                    Sell the {form.id === "stories" ? "story" : form.book.toLowerCase()}
                  </strong>
                  <span>Write the {inWords(form.pitch.map((item) => item.name))}</span>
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
                {formats.map((item) => (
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
              <p className="quiet">{formats.find((item) => item.id === chosen)?.detail}</p>
              {chosen === "pdf" && !script ? <PageSize book={book} onChange={change} /> : null}
              <label className="field">
                <span>Author name</span>
                <input
                  value={book.penName}
                  onChange={(event) => change({ ...book, penName: event.target.value })}
                />
              </label>
            </section>
            {script ? <ScriptFields book={book} onChange={change} /> : null}
            {script ? null : (
              <>
                <section aria-labelledby="publish-look">
                  <h2 id="publish-look">Look</h2>
                  {shaped && (chosen === "epub" || book.trim) ? <DesignLine book={book} /> : null}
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
                <details className="publish-more">
                  <summary>Front and back pages</summary>
                  <FrontAndBack book={book} onChange={change} />
                </details>
              </>
            )}
            {chosen === "pdf" && !script && book.trim ? (
              <CoverSize bookId={bookId} book={book} />
            ) : null}
          </div>
          <div className="publish-result">
            <PagePreview
              path={path}
              bookId={bookId}
              book={book}
              format={chosen}
              script={script}
              only={only}
            />
          </div>
          <footer className="publish-foot">
            {script ? null : (
              <button className="ghost" type="button" onClick={() => setPanel("check")}>
                Check before export
              </button>
            )}
            <button className="ghost" type="button" onClick={() => setPanel("style")}>
              Style report
            </button>
            <span className="spacer" />
            <span role="status">{note}</span>
            <button className="primary" type="button" disabled={busy} onClick={() => void save()}>
              {busy ? "Exporting…" : `Export ${formats.find((item) => item.id === chosen)?.name}`}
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

/** "Logline, Treatment, Query letter" as "logline, the treatment, and the query letter". */
function inWords(names: string[]): string {
  const small = names.map((name) => name.toLowerCase());
  return small.length < 3
    ? small.join(" and the ")
    : `${small.slice(0, -1).join(", the ")}, and the ${small.at(-1)}`;
}

function ScriptFields({ book, onChange }: FieldsProps) {
  return (
    <section>
      <label className="field">
        <span>Contact, for the title page</span>
        <textarea
          rows={3}
          value={book.contact ?? ""}
          onChange={(event) => onChange({ ...book, contact: event.target.value })}
        />
      </label>
      <label className="publish-check">
        <input
          type="checkbox"
          checked={book.acts === true}
          onChange={(event) => onChange({ ...book, acts: event.target.checked })}
        />
        Print the names of the acts, as television scripts do
      </label>
    </section>
  );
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

/** Says how the pages look now, and leads to where that is changed. */
function DesignLine({ book }: { book: BookCompile }) {
  const look = matchingLook(book.design, book.bodyFont, book.headingFont);
  const body = resolveBookFont(book.bodyFont, DEFAULT_BODY_FONT).label;
  const heading = resolveBookFont(book.headingFont, DEFAULT_HEADING_FONT).label;
  return (
    <div className="design-line">
      <div>
        <strong>{look?.name ?? (book.design ? "Your own design" : "Plain pages")}</strong>
        <div className="quiet">
          {body === heading ? body : `${body}, with titles in ${heading}`}
        </div>
      </div>
      <button className="ghost" type="button" onClick={() => useUi.getState().setSection("design")}>
        Design the pages
      </button>
    </div>
  );
}
