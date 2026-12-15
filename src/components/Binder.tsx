import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  emptyBookCompile,
  emptyCompile,
  matterFrom,
  normalizeCompile,
  type BookCompile,
  type CompileFile,
} from "@/data/compile";
import {
  applyPreset,
  bookToPdf,
  COMPILE_PRESETS,
  presetById,
  type ManuscriptOptions,
} from "@/data/exportBook";
import { BOOK_TYPEFACES } from "@/data/bookFonts";
import {
  COVER_PAPERS,
  coverGuidePdf,
  coverSize,
  pdfPageCount,
  type CoverPaper,
} from "@/data/coverSize";
import { INTERIOR_STYLES } from "@/data/interior";
import { PRINT_TRIMS } from "@/data/printBook";
import { childrenOf, planMove } from "@/data/tree";
import type { NodeMeta } from "@/data/types";
import { projectApi } from "@/persistence/api";
import { usePreflightBook } from "@/state/preflight";
import { useStyleReport } from "@/state/styleReport";
import { useProject } from "@/state/project";
import { useVersionImport, VERSION_FILES } from "@/state/versionImport";

const childKind: Record<string, string | undefined> = {
  series: "book",
  book: "chapter",
  chapter: "scene",
};

const childLabel: Record<string, string> = {
  series: "book",
  book: "chapter",
  chapter: "scene",
};

/** The book tree in the sidebar on the writing screen. */
export function BinderTree() {
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const selectScene = useProject((state) => state.selectScene);
  const createNode = useProject((state) => state.createNode);
  const renameNode = useProject((state) => state.renameNode);
  const moveNode = useProject((state) => state.moveNode);
  const deleteNode = useProject((state) => state.deleteNode);
  const splitScene = useProject((state) => state.splitScene);
  const mergeScene = useProject((state) => state.mergeScene);
  const duplicateNode = useProject((state) => state.duplicateNode);
  const exportBook = useProject((state) => state.exportBook);
  const editChapter = useProject((state) => state.editChapter);
  const path = useProject((state) => state.opened?.path ?? "");
  const [compile, setCompile] = useState<CompileFile>(emptyCompile());
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const open = useMemo(() => {
    const ids = new Set(
      nodes.filter((node) => node.kind !== "scene" && !closed.has(node.id)).map((node) => node.id),
    );
    return ids;
  }, [nodes, closed]);

  useEffect(() => {
    if (!path) return;
    let active = true;
    void projectApi()
      .then((api) => api.loadCompile(path))
      .then((file) => {
        if (active) setCompile(file);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path]);

  function saveCompile(bookId: string, book: BookCompile) {
    const next = normalizeCompile({ books: { ...compile.books, [bookId]: book } });
    setCompile(next);
    if (!path) return;
    void projectApi()
      .then((api) => api.writeCompile(path, next))
      .catch(() => undefined);
  }

  const rows = useMemo(() => flatten(nodes, open), [nodes, open]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(event: DragEndEvent) {
    const overId = event.over ? String(event.over.id) : null;
    if (!overId) return;
    const plan = planMove(nodes, String(event.active.id), overId);
    if (!plan) return;
    void moveNode(String(event.active.id), plan.parentId, plan.orderedIds);
  }

  return (
    <div className="binder-tree">
      <div className="sidebar-label">
        <span>Binder</span>
        <button
          className="texty"
          type="button"
          onClick={() => void createNode(null, "series", "New series")}
        >
          Add series
        </button>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={rows.map((node) => node.id)} strategy={verticalListSortingStrategy}>
          {rows.map((node) => (
            <TreeRow
              key={node.id}
              node={node}
              depth={depth(nodes, node)}
              active={node.id === activeId}
              open={open.has(node.id)}
              confirming={confirmId === node.id}
              onOpen={() =>
                setClosed((current) => {
                  const next = new Set(current);
                  if (next.has(node.id)) next.delete(node.id);
                  else next.add(node.id);
                  return next;
                })
              }
              onSelect={() => {
                if (node.kind === "scene") void selectScene(node.id);
                else
                  setClosed((current) => {
                    const next = new Set(current);
                    next.delete(node.id);
                    return next;
                  });
              }}
              onRename={(title) => void renameNode(node.id, title)}
              onAdd={() => {
                const kind = childKind[node.kind];
                if (!kind) return;
                const count =
                  nodes.filter((item) => item.kind === kind && item.parentId === node.id).length +
                  1;
                const title =
                  kind === "chapter"
                    ? `Chapter ${count}`
                    : kind === "scene"
                      ? `Scene ${count}`
                      : `Book ${count}`;
                void createNode(node.id, kind, title);
              }}
              bookCompile={compile.books[node.id] ?? emptyBookCompile()}
              onCompile={(book) => saveCompile(node.id, book)}
              onExport={(format, options) => void exportBook(node.id, format, options)}
              onAskDelete={() => setConfirmId(node.id)}
              onDelete={() => {
                setConfirmId(null);
                void deleteNode(node.id);
              }}
              onSplit={() => void splitScene(node.id)}
              onMerge={() => void mergeScene(node.id)}
              onDuplicate={() => void duplicateNode(node.id)}
              onEditChapter={() => void editChapter(node.id)}
              onImportVersion={(file) =>
                void useVersionImport.getState().load(
                  {
                    kind: node.kind === "book" ? "book" : "chapter",
                    id: node.id,
                    title: node.title,
                  },
                  file,
                )
              }
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  );
}

function TreeRow({
  node,
  depth,
  active,
  open,
  confirming,
  onOpen,
  onSelect,
  onRename,
  onAdd,
  bookCompile,
  onCompile,
  onExport,
  onAskDelete,
  onDelete,
  onSplit,
  onMerge,
  onDuplicate,
  onEditChapter,
  onImportVersion,
}: {
  node: NodeMeta;
  depth: number;
  active: boolean;
  open: boolean;
  confirming: boolean;
  onOpen: () => void;
  onSelect: () => void;
  onRename: (title: string) => void;
  onAdd: () => void;
  bookCompile: BookCompile;
  onCompile: (book: BookCompile) => void;
  onExport: (format: "md" | "docx" | "epub" | "pdf", options: ManuscriptOptions) => void;
  onAskDelete: () => void;
  onDelete: () => void;
  onSplit: () => void;
  onMerge: () => void;
  onDuplicate: () => void;
  onEditChapter: () => void;
  onImportVersion: (file: File) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({
      id: node.id,
    });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(node.title);
  const canAdd = childKind[node.kind] !== undefined;
  const canImportVersion = node.kind === "book" || node.kind === "chapter";
  const menuRef = useRef<HTMLDetailsElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div
      ref={setNodeRef}
      className={`tree-row kind-${node.kind}${active ? " active" : ""}`}
      onContextMenu={(event) => {
        // Right-click opens the same actions menu as the ··· button.
        if (!menuRef.current) return;
        event.preventDefault();
        menuRef.current.open = true;
        menuRef.current.querySelector<HTMLElement>("div button")?.focus();
      }}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        paddingLeft: `${Math.max(0, depth - 1) * 12}px`,
      }}
    >
      {node.kind === "scene" ? (
        <span className="dot" aria-hidden="true" />
      ) : (
        <button
          className="twisty"
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={onOpen}
        >
          {open ? "▾" : "▸"}
        </button>
      )}
      {editing ? (
        <input
          value={title}
          aria-label="Rename"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            setEditing(false);
            if (title.trim() && title !== node.title) onRename(title);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          }}
        />
      ) : (
        <button
          className="label"
          type="button"
          title={node.title}
          aria-current={active ? "true" : undefined}
          onClick={onSelect}
          onDoubleClick={() => setEditing(true)}
        >
          {node.title}
        </button>
      )}
      <div className="tree-tools">
        <button
          className="grip"
          type="button"
          aria-label={`Reorder ${node.title}`}
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
        >
          ⋮⋮
        </button>
        <details className="export" ref={menuRef}>
          <summary aria-label={`Actions for ${node.title}`}>···</summary>
          <div>
            {canAdd ? (
              <button type="button" onClick={(event) => closeMenu(event, onAdd)}>
                Add {childLabel[node.kind]}
              </button>
            ) : null}
            {canImportVersion ? (
              <button
                type="button"
                onClick={(event) => closeMenu(event, () => fileRef.current?.click())}
              >
                Import new version…
              </button>
            ) : null}
            {node.kind === "book" ? (
              <BookCompileFields
                bookId={node.id}
                book={bookCompile}
                onChange={onCompile}
                onExport={(format) =>
                  onExport(format, {
                    penName: bookCompile.penName,
                    sceneBreaks: bookCompile.sceneBreaks,
                    chapterHeadings: bookCompile.chapterHeadings,
                    frontMatter: bookCompile.frontMatter,
                    page: bookCompile.page,
                    sceneBreakMark: bookCompile.sceneBreakMark,
                    matter: matterFrom(bookCompile),
                    interior:
                      bookCompile.interior === "novel" || bookCompile.interior === "compact"
                        ? bookCompile.interior
                        : "plain",
                    bodyFont: bookCompile.bodyFont,
                    headingFont: bookCompile.headingFont,
                    print: bookCompile.trim
                      ? {
                          trim: bookCompile.trim,
                          widthIn: bookCompile.customWidth,
                          heightIn: bookCompile.customHeight,
                          bleed: bookCompile.bleed,
                        }
                      : undefined,
                  })
                }
              />
            ) : null}
            {node.kind === "scene" ? (
              <>
                <button type="button" onClick={(event) => closeMenu(event, onSplit)}>
                  Split at cursor
                </button>
                <button type="button" onClick={(event) => closeMenu(event, onMerge)}>
                  Merge with next
                </button>
                <button type="button" onClick={(event) => closeMenu(event, onDuplicate)}>
                  Duplicate
                </button>
              </>
            ) : null}
            {node.kind === "chapter" ? (
              <>
                <button type="button" onClick={(event) => closeMenu(event, onEditChapter)}>
                  Edit as one chapter
                </button>
                <button type="button" onClick={(event) => closeMenu(event, onDuplicate)}>
                  Duplicate
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={(event) => closeMenu(event, confirming ? onDelete : onAskDelete)}
            >
              {confirming
                ? node.kind === "series"
                  ? "Confirm delete"
                  : "Confirm move to trash"
                : node.kind === "series"
                  ? "Delete"
                  : "Move to trash"}
            </button>
          </div>
        </details>
        {canImportVersion ? (
          <input
            ref={fileRef}
            type="file"
            hidden
            accept={VERSION_FILES}
            aria-label={`Import new version of ${node.title}`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              menuRef.current?.removeAttribute("open");
              if (file) onImportVersion(file);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

function BookCompileFields({
  bookId,
  book,
  onChange,
  onExport,
}: {
  bookId: string;
  book: BookCompile;
  onChange: (book: BookCompile) => void;
  onExport: (format: "md" | "docx" | "epub" | "pdf") => void;
}) {
  const [coverPages, setCoverPages] = useState("");
  const [coverPaper, setCoverPaper] = useState<CoverPaper>("white");
  const [coverBleed, setCoverBleed] = useState(true);
  const [coverNote, setCoverNote] = useState("");
  const trim =
    book.trim && book.trim !== "custom"
      ? PRINT_TRIMS[book.trim]
      : book.trim === "custom"
        ? { width: book.customWidth, height: book.customHeight }
        : null;
  const cover = trim
    ? coverSize({
        paper: coverPaper,
        pageCount: Number(coverPages),
        trimWidthIn: trim.width,
        trimHeightIn: trim.height,
        bleed: coverBleed,
      })
    : null;
  const choosePreset = (id: string) => {
    const preset = presetById(id);
    if (!preset) {
      onChange({ ...book, preset: "" });
      return;
    }
    const applied = applyPreset(preset, {
      penName: book.penName,
      sceneBreaks: book.sceneBreaks,
      chapterHeadings: book.chapterHeadings,
      frontMatter: book.frontMatter,
      matter: matterFrom(book),
    });
    onChange({
      ...book,
      preset: preset.id,
      sceneBreaks: applied.sceneBreaks,
      chapterHeadings: applied.chapterHeadings,
      frontMatter: applied.frontMatter,
      page: applied.page ?? "letter",
      sceneBreakMark: applied.sceneBreakMark ?? "#",
      trim: preset.id === "print" ? "6x9" : book.trim,
    });
  };
  return (
    <>
      <label className="field">
        Compile preset
        <select
          aria-label="Compile preset"
          value={book.preset}
          onChange={(event) => choosePreset(event.target.value)}
        >
          <option value="">Custom</option>
          {COMPILE_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
        </select>
      </label>
      {book.preset ? (
        <p className="quiet">
          {COMPILE_PRESETS.find((preset) => preset.id === book.preset)?.detail}
        </p>
      ) : null}
      <label className="field">
        Pen name
        <input
          aria-label="Pen name"
          value={book.penName}
          onChange={(event) => onChange({ ...book, penName: event.target.value })}
        />
      </label>
      <label className="quiet">
        <input
          type="checkbox"
          checked={book.sceneBreaks}
          onChange={(event) => onChange({ ...book, preset: "", sceneBreaks: event.target.checked })}
        />{" "}
        Scene breaks
      </label>
      <label className="quiet">
        <input
          type="checkbox"
          checked={book.chapterHeadings}
          onChange={(event) =>
            onChange({ ...book, preset: "", chapterHeadings: event.target.checked })
          }
        />{" "}
        Chapter headings
      </label>
      <label className="quiet">
        <input
          type="checkbox"
          checked={book.frontMatter}
          onChange={(event) => onChange({ ...book, preset: "", frontMatter: event.target.checked })}
        />{" "}
        Title page
      </label>
      <label className="field">
        Interior
        <select
          aria-label="Interior"
          value={book.interior || "plain"}
          onChange={(event) =>
            onChange({
              ...book,
              interior: event.target.value as BookCompile["interior"],
            })
          }
        >
          {INTERIOR_STYLES.map((style) => (
            <option key={style.id} value={style.id}>
              {style.name}
            </option>
          ))}
        </select>
      </label>
      {INTERIOR_STYLES.find((style) => style.id === (book.interior || "plain"))?.detail ? (
        <p className="quiet">
          {INTERIOR_STYLES.find((style) => style.id === (book.interior || "plain"))?.detail}
        </p>
      ) : null}
      <label className="field">
        Body font
        <select
          aria-label="Body font"
          value={book.bodyFont || "literata"}
          onChange={(event) => onChange({ ...book, bodyFont: event.target.value })}
        >
          {BOOK_TYPEFACES.map((face) => (
            <option key={face.id} value={face.id}>
              {face.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Heading font
        <select
          aria-label="Heading font"
          value={book.headingFont || "source-sans-3"}
          onChange={(event) => onChange({ ...book, headingFont: event.target.value })}
        >
          {BOOK_TYPEFACES.map((face) => (
            <option key={face.id} value={face.id}>
              {face.label}
            </option>
          ))}
        </select>
      </label>
      <p className="quiet">Print PDF and EPUB. The manuscript page stays monospace.</p>
      <label className="field">
        Print trim
        <select
          aria-label="Print trim"
          value={book.trim}
          onChange={(event) =>
            onChange({
              ...book,
              trim: event.target.value as BookCompile["trim"],
            })
          }
        >
          <option value="">Manuscript page</option>
          {Object.entries(PRINT_TRIMS).map(([id, trim]) => (
            <option key={id} value={id}>
              {trim.label}
            </option>
          ))}
          <option value="custom">Custom</option>
        </select>
      </label>
      {book.trim === "custom" ? (
        <>
          <label className="field">
            Width, inches
            <input
              aria-label="Trim width in inches"
              type="number"
              min={4}
              max={8.5}
              step={0.01}
              value={book.customWidth || ""}
              onChange={(event) => onChange({ ...book, customWidth: Number(event.target.value) })}
            />
          </label>
          <label className="field">
            Height, inches
            <input
              aria-label="Trim height in inches"
              type="number"
              min={6}
              max={11.5}
              step={0.01}
              value={book.customHeight || ""}
              onChange={(event) => onChange({ ...book, customHeight: Number(event.target.value) })}
            />
          </label>
        </>
      ) : null}
      <button
        type="button"
        onClick={(event) => closeMenu(event, () => usePreflightBook.getState().open(bookId))}
      >
        Check before export
      </button>
      <button
        type="button"
        onClick={(event) => closeMenu(event, () => useStyleReport.getState().open(bookId))}
      >
        Style report
      </button>
      <label className="quiet">
        <input
          type="checkbox"
          checked={book.bleed}
          onChange={(event) => onChange({ ...book, bleed: event.target.checked })}
        />{" "}
        Bleed (0.125 in)
      </label>
      <details>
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
            {label}
            <textarea
              aria-label={label}
              rows={2}
              value={book[key]}
              onChange={(event) => onChange({ ...book, [key]: event.target.value })}
            />
          </label>
        ))}
      </details>
      <details>
        <summary>Cover size</summary>
        <label className="field">
          Paper
          <select
            aria-label="Cover paper"
            value={coverPaper}
            onChange={(event) => setCoverPaper(event.target.value as CoverPaper)}
          >
            {COVER_PAPERS.map((paper) => (
              <option key={paper.id} value={paper.id}>
                {paper.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Page count
          <input
            aria-label="Cover page count"
            type="number"
            min={1}
            value={coverPages}
            onChange={(event) => setCoverPages(event.target.value)}
          />
        </label>
        <label className="quiet">
          <input
            type="checkbox"
            checked={coverBleed}
            aria-label="Cover bleed"
            onChange={(event) => setCoverBleed(event.target.checked)}
          />{" "}
          Cover bleed (0.125 in)
        </label>
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const opened = useProject.getState().opened;
              if (!opened || !book.trim) {
                setCoverNote("Pick a print trim to count the print PDF.");
                return;
              }
              setCoverNote("Counting pages…");
              const exported = await (await projectApi()).readBook(opened.path, bookId);
              const bytes = await bookToPdf(exported, {
                penName: book.penName,
                sceneBreaks: book.sceneBreaks,
                chapterHeadings: book.chapterHeadings,
                frontMatter: book.frontMatter,
                page: book.page,
                sceneBreakMark: book.sceneBreakMark,
                matter: matterFrom(book),
                interior:
                  book.interior === "novel" || book.interior === "compact"
                    ? book.interior
                    : "plain",
                bodyFont: book.bodyFont,
                headingFont: book.headingFont,
                print: {
                  trim: book.trim,
                  widthIn: book.customWidth,
                  heightIn: book.customHeight,
                  bleed: book.bleed,
                },
              });
              const count = await pdfPageCount(bytes);
              setCoverPages(String(count));
              setCoverNote("");
            })();
          }}
        >
          Use the print page count
        </button>
        {cover ? (
          <p className="quiet">
            Spine {cover.spineIn.toFixed(3)} in ({cover.spineMm.toFixed(2)} mm, {cover.spinePx} px).
            Full cover {cover.widthIn.toFixed(3)} × {cover.heightIn.toFixed(3)} in (
            {cover.widthMm.toFixed(1)} × {cover.heightMm.toFixed(1)} mm, {cover.widthPx} ×{" "}
            {cover.heightPx} px at 300 dpi).
            {cover.spineText
              ? " Spine text is allowed."
              : " Fewer than 79 pages, so no spine text."}
          </p>
        ) : (
          <p className="quiet">Pick a trim and a page count. KDP covers use 0.125 in of bleed.</p>
        )}
        {coverNote ? <p className="quiet">{coverNote}</p> : null}
        <button
          type="button"
          disabled={!cover}
          onClick={() => {
            if (!cover) return;
            void (async () => {
              const bytes = await coverGuidePdf(cover);
              const api = await projectApi();
              const dest = await api.pickSave("cover-guide.pdf");
              if (dest) await api.writeExportFile(dest, bytes);
            })();
          }}
        >
          Save cover guide
        </button>
      </details>
      {(["md", "docx", "epub", "pdf"] as const).map((format) => (
        <button
          key={format}
          type="button"
          onClick={(event) => closeMenu(event, () => onExport(format))}
        >
          Export {format === "md" ? "Markdown" : format.toUpperCase()}
        </button>
      ))}
    </>
  );
}

function closeMenu(event: { currentTarget: EventTarget | null }, action: () => void) {
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.closest("details")?.removeAttribute("open");
  }
  action();
}

function flatten(nodes: NodeMeta[], open: Set<string>): NodeMeta[] {
  const rows: NodeMeta[] = [];
  const walk = (parentId: string | null) => {
    for (const node of childrenOf(nodes, parentId)) {
      rows.push(node);
      if (node.kind !== "scene" && open.has(node.id)) walk(node.id);
    }
  };
  walk(null);
  return rows;
}

function depth(nodes: NodeMeta[], node: NodeMeta): number {
  let level = 0;
  let parent = node.parentId;
  while (parent) {
    level += 1;
    parent = nodes.find((item) => item.id === parent)?.parentId ?? null;
  }
  return level;
}
