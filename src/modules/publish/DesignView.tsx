import { useEffect, useState, type ReactNode } from "react";
import { TopBar } from "@/components/TopBar";
import {
  BOOK_LOOKS,
  DESIGN_SIZES,
  designFromInterior,
  matchingLook,
  ORNAMENTS,
  type BookDesign,
  type BookLook,
} from "@/data/bookDesign";
import {
  BOOK_TYPEFACES,
  DEFAULT_BODY_FONT,
  DEFAULT_HEADING_FONT,
  resolveBookFont,
} from "@/data/bookFonts";
import type { BookCompile } from "@/data/compile";
import { PRINT_TRIMS } from "@/data/printBook";
import { loadWritingFace } from "@/data/writingFont";
import { useUi } from "@/state/ui";
import { BookSelect } from "./BookSelect";
import { FrontAndBack } from "./FrontAndBack";
import { SpreadPreview } from "./SpreadPreview";
import { useBookCompile } from "./useBookCompile";
import "./publish.css";

/** The size most novels are printed at, until the writer picks one. */
const FIRST_TRIM = "5.5x8.5";

export function DesignView() {
  const { ready, path, books, bookId, title, book, change, note } = useBookCompile();
  if (!ready) return null;
  const design = book.design ?? designFromInterior(book.interior);
  const trim = book.trim || FIRST_TRIM;
  const shown: BookCompile = { ...book, trim, design };
  // A choice here means the book has a designed page, so the PDF stops being a manuscript.
  const set = (next: Partial<BookCompile>) => change({ ...shown, preset: "", ...next });
  const edit = (next: Partial<BookDesign>) => set({ design: { ...design, ...next } });
  const look = matchingLook(book.design, book.bodyFont, book.headingFont);

  return (
    <div className="view publish">
      <TopBar>
        <span className="topbar-title">Page Design</span>
        <BookSelect label="Book to design" books={books} bookId={bookId} />
        <span className="spacer" />
      </TopBar>
      {!bookId ? (
        <div className="view-body publish-panel">
          <p className="lede">
            Add a book in the binder first. Then you can design its pages here.
          </p>
        </div>
      ) : (
        <div className="publish-columns">
          <div className="publish-choices">
            <h1>{title}</h1>
            <section aria-labelledby="design-look">
              <h2 id="design-look">Start from a look</h2>
              <div className="looks">
                {BOOK_LOOKS.map((item) => (
                  <LookCard
                    key={item.id}
                    look={item}
                    on={look?.id === item.id}
                    onPick={() =>
                      set({
                        design: item.design,
                        bodyFont: item.bodyFont,
                        headingFont: item.headingFont,
                      })
                    }
                  />
                ))}
              </div>
              <p className="quiet">
                {look?.detail ?? "Your own design. A look replaces every choice below."}
              </p>
            </section>
            <Part name="Page" open>
              <Choice
                label="Page size"
                value={trim}
                options={[
                  ...Object.entries(PRINT_TRIMS).map(([id, item]) => [id, item.label] as const),
                  ["custom", "Custom size"],
                ]}
                onChange={(value) => set({ trim: value as BookCompile["trim"] })}
              />
              {trim === "custom" ? (
                <div className="publish-pair">
                  <Size
                    label="Width, inches"
                    value={book.customWidth || 6}
                    min={4}
                    max={8.5}
                    step={0.01}
                    onChange={(customWidth) => set({ customWidth })}
                  />
                  <Size
                    label="Height, inches"
                    value={book.customHeight || 9}
                    min={6}
                    max={11.5}
                    step={0.01}
                    onChange={(customHeight) => set({ customHeight })}
                  />
                </div>
              ) : null}
              <Choice
                label="Margins"
                value={design.margins}
                options={[
                  ["snug", "Snug, fewer pages"],
                  ["normal", "Normal"],
                  ["roomy", "Roomy"],
                ]}
                onChange={(margins) => edit({ margins })}
              />
              <p className="quiet">
                The inside margin grows with the number of pages, as printers ask.
              </p>
            </Part>
            <Part name="Text" open>
              <FontChoice
                label="Text font"
                value={book.bodyFont || DEFAULT_BODY_FONT}
                onChange={(bodyFont) => set({ bodyFont })}
              />
              <div className="publish-pair">
                <Size
                  label="Text size, points"
                  value={design.bodySize}
                  {...DESIGN_SIZES.bodySize}
                  step={0.5}
                  onChange={(bodySize) => edit({ bodySize })}
                />
                <Size
                  label="Line spacing"
                  value={Number(design.spacing.toFixed(2))}
                  {...DESIGN_SIZES.spacing}
                  step={0.05}
                  onChange={(spacing) => edit({ spacing })}
                />
              </div>
              <Choice
                label="Right edge"
                value={design.align}
                options={[
                  ["justify", "Even on both sides"],
                  ["left", "Ragged"],
                ]}
                onChange={(align) => edit({ align })}
              />
              <Choice
                label="New paragraphs"
                value={design.paragraphs}
                options={[
                  ["indent", "Indented"],
                  ["space", "A line apart"],
                ]}
                onChange={(paragraphs) => edit({ paragraphs })}
              />
            </Part>
            <Part name="Chapter openings" open>
              <FontChoice
                label="Title font"
                value={book.headingFont || DEFAULT_HEADING_FONT}
                onChange={(headingFont) => set({ headingFont })}
              />
              <div className="publish-pair">
                <Size
                  label="Title size, points"
                  value={design.titleSize}
                  {...DESIGN_SIZES.titleSize}
                  step={1}
                  onChange={(titleSize) => edit({ titleSize })}
                />
                <Choice
                  label="Title style"
                  value={design.titleFace}
                  options={[
                    ["regular", "Regular"],
                    ["italic", "Italic"],
                    ["bold", "Bold"],
                  ]}
                  onChange={(titleFace) => edit({ titleFace })}
                />
                <Choice
                  label="Title side"
                  value={design.titleAlign}
                  options={[
                    ["left", "Left"],
                    ["center", "Center"],
                    ["right", "Right"],
                  ]}
                  onChange={(titleAlign) => edit({ titleAlign })}
                />
                <Choice
                  label="Title height"
                  value={design.titleDrop}
                  options={[
                    ["top", "Top of the page"],
                    ["some", "A little lower"],
                    ["deep", "A third down"],
                  ]}
                  onChange={(titleDrop) => edit({ titleDrop })}
                />
              </div>
              <Choice
                label="Chapter number"
                value={design.chapterNumber}
                options={[
                  ["none", "None"],
                  ["figure", "4"],
                  ["word", "Four"],
                  ["chapter", "Chapter Four"],
                ]}
                onChange={(chapterNumber) => edit({ chapterNumber })}
              />
              <Choice
                label="First line"
                value={design.firstLine}
                options={[
                  ["plain", "Plain"],
                  ["dropcap", "Large first letter"],
                  ["caps", "First words in capitals"],
                ]}
                onChange={(firstLine) => edit({ firstLine })}
              />
              <Choice
                label="Chapters start on"
                value={design.chapterStart}
                options={[
                  ["right", "A right-hand page"],
                  ["next", "The next page"],
                ]}
                onChange={(chapterStart) => edit({ chapterStart })}
              />
              <Check
                label="Print chapter titles"
                on={book.chapterHeadings}
                onChange={(chapterHeadings) => set({ chapterHeadings })}
              />
              <Check
                label="Titles in capitals"
                on={design.titleCase === "upper"}
                onChange={(on) => edit({ titleCase: on ? "upper" : "typed" })}
              />
              <Check
                label="Line under the title"
                on={design.titleRule}
                onChange={(titleRule) => edit({ titleRule })}
              />
            </Part>
            <Part name="Scene breaks">
              <Choice
                label="Between scenes"
                value={design.sceneBreak}
                options={[
                  ["space", "White space"],
                  ...ORNAMENTS.map((item) => [item.id, item.name] as const),
                  ["mark", "Your own characters"],
                ]}
                onChange={(sceneBreak) =>
                  set({ design: { ...design, sceneBreak }, sceneBreaks: true })
                }
              />
              {design.sceneBreak === "mark" ? (
                <label className="field">
                  <span>Characters</span>
                  <input
                    value={book.sceneBreakMark}
                    maxLength={12}
                    onChange={(event) => set({ sceneBreakMark: event.target.value })}
                  />
                </label>
              ) : null}
            </Part>
            <Part name="Headers and page numbers">
              <Choice
                label="Top of the page"
                value={design.header}
                options={[
                  ["none", "Nothing"],
                  ["names", "Author and title"],
                  ["chapter", "Title and chapter"],
                ]}
                onChange={(header) => edit({ header })}
              />
              <Choice
                label="Page number"
                value={design.folio}
                options={[
                  ["center", "Bottom, center"],
                  ["outside", "Bottom, outer corner"],
                  ["top", "Top, outer corner"],
                  ["none", "None"],
                ]}
                onChange={(folio) => edit({ folio })}
              />
              <p className="quiet">Chapter openings and blank pages have neither.</p>
            </Part>
            <Part name="Front and back pages">
              <label className="field">
                <span>Author name</span>
                <input
                  value={book.penName}
                  onChange={(event) => set({ penName: event.target.value })}
                />
              </label>
              <Check
                label="Author name on the title page"
                on={book.frontMatter}
                onChange={(frontMatter) => set({ frontMatter })}
              />
              <Check
                label="Contents page in print"
                on={design.contents}
                onChange={(contents) => edit({ contents })}
              />
              <FrontAndBack book={book} onChange={set} />
            </Part>
          </div>
          <div className="publish-result">
            <SpreadPreview key={bookId} path={path} bookId={bookId} book={shown} />
          </div>
          <footer className="publish-foot">
            <span className="quiet">
              Used for the print PDF and the ebook. A Word file for an agent stays a plain
              manuscript.
            </span>
            <span className="spacer" />
            <span role="status">{note}</span>
            <button
              className="primary"
              type="button"
              onClick={() => useUi.getState().setSection("publish")}
            >
              Go to Publish
            </button>
          </footer>
        </div>
      )}
    </div>
  );
}

function LookCard({ look, on, onPick }: { look: BookLook; on: boolean; onPick: () => void }) {
  useEffect(() => {
    void loadWritingFace(look.headingFont);
    void loadWritingFace(look.bodyFont);
  }, [look]);
  const { design } = look;
  const heading = resolveBookFont(look.headingFont, DEFAULT_HEADING_FONT);
  const body = resolveBookFont(look.bodyFont, DEFAULT_BODY_FONT);
  return (
    <button type="button" aria-pressed={on} aria-label={look.name} onClick={onPick}>
      <span className="look-page" aria-hidden="true" style={{ textAlign: design.titleAlign }}>
        <span
          style={{
            fontFamily: `"${heading.name}", ${heading.generic}`,
            fontSize: Math.round(design.titleSize * 0.75),
            fontStyle: design.titleFace === "italic" ? "italic" : "normal",
            fontWeight: design.titleFace === "bold" ? 700 : 400,
            textTransform: design.titleCase === "upper" ? "uppercase" : "none",
          }}
        >
          Harbor
        </span>
        <span
          className={design.firstLine === "dropcap" ? "look-text look-drop" : "look-text"}
          style={{
            fontFamily: `"${body.name}", ${body.generic}`,
            fontSize: Math.round(design.bodySize * 0.78 * 10) / 10,
          }}
        >
          {design.firstLine === "caps" ? "THE LAMP WENT OUT" : "The lamp went out"} before the boats
          came in.
        </span>
      </span>
      <strong>{look.name}</strong>
    </button>
  );
}

function Part({
  name,
  open = false,
  children,
}: {
  name: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="publish-more" open={open}>
      <summary>{name}</summary>
      {children}
    </details>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

function FontChoice(props: { label: string; value: string; onChange: (value: string) => void }) {
  return <Choice {...props} options={BOOK_TYPEFACES.map((face) => [face.id, face.label])} />;
}

function Size({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        value={draft ?? value}
        min={min}
        max={max}
        step={step}
        // Typing "12" passes through "1", so a number counts only once it is in range.
        onChange={(event) => {
          setDraft(event.target.value);
          const next = event.target.valueAsNumber;
          if (next >= min && next <= max && next !== value) onChange(next);
        }}
        onBlur={() => setDraft(null)}
      />
    </label>
  );
}

function Check({
  label,
  on,
  onChange,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="publish-check">
      <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}
