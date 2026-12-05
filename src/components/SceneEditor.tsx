import { Mark, mergeAttributes } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Y from "yjs";
import type { MentionEntry } from "@/data/mentions";
import { stripNoteMarkup } from "@/data/notes";
import type { MarginNote, SceneContent } from "@/data/types";
import { countWords } from "@/data/words";
import { encodeBase64 } from "@/lib/base64";
import { documentFromSidecar } from "@/data/sidecar";
import { mentionExtension } from "@/modules/world/mentions";
import { useUi } from "@/state/ui";

import { prepareLocation } from "@/mobile/locations";
import { markdownFromState } from "@/data/sync/conflicts";
import { registerFlush } from "@/mobile/flush";
import { projectApi, type SceneWriteGuard } from "@/persistence/api";
import { applySidecar, joinNotes, mergeSidecars } from "@/data/sync/merge";
import { useProject } from "@/state/project";

const MarginNoteMark = Mark.create({
  name: "marginNote",
  inclusive: false,
  addAttributes() {
    return {
      noteId: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-note-id"),
        renderHTML: (attributes: { noteId?: string }) =>
          attributes.noteId ? { "data-note-id": attributes.noteId } : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-note-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "note-anchor" }), 0];
  },
});

export function SceneEditor({
  scene,
  notesEnabled,
  onSave,
  onDirty,
  onWords,
  mentions = [],
  onOpenMention,
  header,
  marginTop,
  marginBottom,
  phone = false,
  notesOpen = false,
  onNotes,
  projectPath,
  showMargin = true,
}: {
  scene: SceneContent;
  notesEnabled: boolean;
  /** Shown above the page, inside the page column (the scene title). */
  header?: ReactNode;
  /** Shown in the right margin before the notes (continuity flags). */
  marginTop?: ReactNode;
  /** Shown in the right margin after the notes (Ask the margin, gentle offers). */
  marginBottom?: ReactNode;
  phone?: boolean;
  notesOpen?: boolean;
  onNotes?: (open: boolean) => void;
  projectPath?: string;
  showMargin?: boolean;
  mentions?: MentionEntry[];
  onOpenMention?: (id: string) => void;
  onSave: (
    id: string,
    body: string,
    words: number,
    yjsBase64: string,
    notes: MarginNote[],
    guard?: SceneWriteGuard,
  ) => Promise<void>;
  onDirty: () => void;
  onWords: (words: number) => void;
}) {
  const [sidecar] = useState(() => documentFromSidecar(scene.yjsBase64));
  const ydoc = sidecar.doc;
  const [notes, setNotes] = useState(scene.notes);
  const [thought, setThought] = useState("");
  const [focused, setFocused] = useState(false);
  const [keyboard, setKeyboard] = useState(0);
  const lastDisk = useRef(scene.yjsBase64);
  const lastNotes = useRef(scene.notes);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    if (!phone) return;
    const vp = window.visualViewport;
    if (!vp) return;
    const resize = () => setKeyboard(Math.max(0, window.innerHeight - vp.height - vp.offsetTop));
    resize();
    vp.addEventListener("resize", resize);
    vp.addEventListener("scroll", resize);
    return () => {
      vp.removeEventListener("resize", resize);
      vp.removeEventListener("scroll", resize);
    };
  }, [phone]);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const notesRef = useRef(notes);
  const columnRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ left: number; top: number } | null>(null);
  const placeBar = (current: Editor) => {
    const column = columnRef.current;
    const { from, to, empty } = current.state.selection;
    if (empty || !column) {
      setBar(null);
      return;
    }
    const start = current.view.coordsAtPos(from);
    const end = current.view.coordsAtPos(to);
    const box = column.getBoundingClientRect();
    const middle = start.top === end.top ? (start.left + end.right) / 2 : start.left + 90;
    const left = Math.min(Math.max(middle - box.left, 150), Math.max(150, box.width - 150));
    setBar({ left, top: start.top - box.top - 8 });
  };
  const seeded = useRef(false);
  const capture = useUi((state) => state.capture);
  const mentionBox = useRef({ entries: mentions, open: onOpenMention });
  const timer = useRef(0);
  const saveRef = useRef<(editor: Editor | null) => Promise<void>>(async () => undefined);
  const schedule = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void saveRef.current(null), 700);
  };
  useEffect(() => {
    notesRef.current = notes;
    mentionBox.current = { entries: mentions, open: onOpenMention };
  }, [notes, mentions, onOpenMention]);

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ undoRedo: false, link: false }),
      Markdown,
      Placeholder.configure({ placeholder: "The page is blank. Begin when you are ready." }),
      Collaboration.configure({ document: ydoc }),
      MarginNoteMark,
      mentionExtension(
        // Read after render, when ProseMirror asks for decorations.
        // eslint-disable-next-line react-hooks/refs
        () => mentionBox.current.entries,
        // eslint-disable-next-line react-hooks/refs
        (id) => mentionBox.current.open?.(id),
      ),
    ],
    editorProps: { attributes: { class: "manuscript", "aria-label": "Manuscript" } },
    onSelectionUpdate: ({ editor: current }) => placeBar(current),
    onFocus: ({ editor: current }) => {
      setFocused(true);
      placeBar(current);
    },
    onBlur: ({ event }) => {
      setFocused(false);
      const next = event.relatedTarget;
      if (!(next instanceof Node) || !barRef.current?.contains(next)) setBar(null);
    },
    onCreate: ({ editor: created }) => {
      if (
        !seeded.current &&
        !sidecar.trusted &&
        scene.body.trim() &&
        created.getText().trim() === ""
      ) {
        seeded.current = true;
        created.commands.setContent(scene.body, { contentType: "markdown" });
      }
      queueMicrotask(() => onWords(countWords(stripNoteMarkup(created.getMarkdown()))));
    },
    onUpdate: ({ editor: current }) => {
      queueMicrotask(() => {
        onDirty();
        onWords(countWords(stripNoteMarkup(current.getMarkdown())));
        schedule();
      });
    },
  });

  const save = (current: Editor | null = editor) => {
    const target = current ?? editor;
    if (!target || target.isDestroyed) return queue.current;
    // Capture before awaiting disk IO. A tab or scene change can destroy the editor.
    const captured = encodeBase64(Y.encodeStateAsUpdate(ydoc));
    const originalText = stripNoteMarkup(target.getMarkdown());
    const initialNotes = notesRef.current;
    const baseState = lastDisk.current;
    const baseNotes = lastNotes.current;
    const run = async () => {
      let guard: SceneWriteGuard | undefined;
      let saved = captured,
        markdown = originalText,
        mergedNotes = initialNotes;
      if (projectPath) {
        const disk = await (await projectApi()).readScene(projectPath, scene.id);
        guard = {
          yjsBase64: disk.yjsBase64,
          body: disk.body,
          notes: disk.notes,
          archive:
            disk.yjsBase64 !== baseState ||
            JSON.stringify(disk.notes) !== JSON.stringify(baseNotes),
        };
        if (disk.yjsBase64 && disk.yjsBase64 !== baseState) {
          saved = mergeSidecars(saved, disk.yjsBase64);
          markdown = markdownFromState(saved);
          if (!target.isDestroyed) applySidecar(ydoc, disk.yjsBase64);
        }
        const additions = disk.notes.filter((n) => !baseNotes.some((old) => old.id === n.id));
        const adopt = (current: MarginNote[]) =>
          current.flatMap((note) => {
            const old = baseNotes.find((n) => n.id === note.id);
            if (!old || old.body !== note.body || old.quote !== note.quote) return [note];
            const remote = disk.notes.find((n) => n.id === note.id);
            return remote ? [remote] : [];
          });
        mergedNotes = adopt(initialNotes);
        if (additions.length) {
          mergedNotes = joinNotes(mergedNotes, additions);
          if (!target.isDestroyed) {
            notesRef.current = joinNotes(notesRef.current, additions);
            setNotes(notesRef.current);
          }
        }
      }
      const words = countWords(markdown);
      if (!target.isDestroyed) onWords(words);
      await onSave(scene.id, markdown, words, saved, mergedNotes, guard);
      lastDisk.current = saved;
      lastNotes.current = mergedNotes;
      if (
        !target.isDestroyed &&
        notesRef.current === initialNotes &&
        JSON.stringify(initialNotes) !== JSON.stringify(mergedNotes)
      ) {
        notesRef.current = mergedNotes;
        setNotes(mergedNotes);
      }
    };
    queue.current = queue.current
      .then(run)
      .catch((err) => useProject.setState({ saveState: "dirty", error: String(err) }));
    return queue.current;
  };
  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(editor.state.tr.setMeta("mentions-refresh", true));
  }, [editor, mentions]);

  useEffect(() => {
    if (!capture || !editor) return;
    const text = useUi.getState().takeCapture();
    if (!text) return;
    const note: MarginNote = {
      id: crypto.randomUUID(),
      quote: "A stray thought",
      body: text,
      created: new Date().toISOString(),
    };
    const next = [...notesRef.current, note];
    notesRef.current = next;
    setNotes(next);
    void saveRef.current(editor);
  }, [capture, editor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    const visible = () => {
      void (async () => {
        if (document.visibilityState === "visible" && projectPath)
          await prepareLocation(projectPath);
        await saveRef.current(editor);
      })().catch((err) => useProject.setState({ error: String(err) }));
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer.current);
      void save();
    };
    // The editor instance is stable for this scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(
    () =>
      registerFlush(async () => {
        clearTimeout(timer.current);
        await saveRef.current(editor);
      }),
    [editor],
  );

  const selected = editor ? !editor.state.selection.empty : false;

  return (
    <>
      <div className="page-column" ref={columnRef}>
        {header}
        <EditorContent editor={editor} />
        {(phone && focused) || (!phone && bar && selected) ? (
          <div
            ref={barRef}
            className={phone ? "phone-format" : "format-float"}
            role="toolbar"
            aria-label="Formatting"
            style={
              phone
                ? { bottom: keyboard || "calc(56px + env(safe-area-inset-bottom))" }
                : { left: bar?.left, top: bar?.top }
            }
            onBlur={(event) => {
              const next = event.relatedTarget;
              const inside =
                next instanceof Node &&
                (barRef.current?.contains(next) || editor?.view.dom.contains(next));
              if (!inside) setBar(null);
            }}
          >
            <FormatButton editor={editor} name="bold" label="Bold" short="B" />
            <FormatButton editor={editor} name="italic" label="Italic" short="I" />
            <FormatButton editor={editor} name="heading" label="Heading" short="H" />
            <FormatButton editor={editor} name="blockquote" label="Quote" short="“ ”" />
            {notesEnabled ? (
              <button
                className="note-button"
                type="button"
                disabled={!selected}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setAsking(true);
                  onNotes?.(true);
                  setDraft("");
                  setBar(null);
                }}
              >
                Margin note
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {showMargin && (!phone || notesOpen) ? (
        <aside
          className={phone ? "phone-sheet" : "margin"}
          aria-label={notesEnabled ? "Margin notes" : "Margin"}
        >
          {phone && (
            <button className="texty" onClick={() => onNotes?.(false)}>
              Close notes
            </button>
          )}
          {marginTop}
          {notesEnabled && asking && editor ? (
            <form
              className="note-item"
              onSubmit={(event) => {
                event.preventDefault();
                const quote = editor.state.doc.textBetween(
                  editor.state.selection.from,
                  editor.state.selection.to,
                  " ",
                );
                if (!quote.trim()) return;
                const note: MarginNote = {
                  id: crypto.randomUUID(),
                  quote,
                  body: draft.trim(),
                  created: new Date().toISOString(),
                };
                editor.chain().focus().setMark("marginNote", { noteId: note.id }).run();
                const next = [...notesRef.current, note];
                setNotes(next);
                notesRef.current = next;
                setAsking(false);
                setDraft("");
                void save();
              }}
            >
              <label className="field">
                <span>Note</span>
                <textarea
                  autoFocus
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              </label>
              <div className="actions">
                <button className="primary" type="submit">
                  Keep note
                </button>
                <button className="ghost" type="button" onClick={() => setAsking(false)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
          {notesEnabled
            ? notes.map((note) => (
                <article className="note-item" key={note.id}>
                  <p className="quote">“{note.quote}”</p>
                  <textarea
                    value={note.body}
                    aria-label="Margin note"
                    onChange={(event) => {
                      const next = notes.map((item) =>
                        item.id === note.id ? { ...item, body: event.target.value } : item,
                      );
                      setNotes(next);
                      notesRef.current = next;
                      schedule();
                    }}
                  />
                  <button
                    className="texty"
                    type="button"
                    onClick={() => {
                      if (editor) clearNoteMark(editor, note.id);
                      const next = notes.filter((item) => item.id !== note.id);
                      setNotes(next);
                      notesRef.current = next;
                      void save();
                    }}
                  >
                    Remove note
                  </button>
                </article>
              ))
            : null}
          {notesEnabled && notes.length === 0 && !asking ? (
            <p className="quiet">Select a sentence to leave a note in the margin.</p>
          ) : null}
          {phone && notesEnabled && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (thought.trim()) {
                  useUi.getState().requestCapture(thought.trim());
                  setThought("");
                }
              }}
            >
              <label className="field">
                Quick capture
                <input
                  placeholder="A stray thought"
                  value={thought}
                  onChange={(e) => setThought(e.target.value)}
                />
              </label>
              <button disabled={!thought.trim()}>Keep thought</button>
            </form>
          )}
          {marginBottom}
        </aside>
      ) : null}
    </>
  );
}

function FormatButton({
  editor,
  name,
  label,
  short,
}: {
  editor: Editor | null;
  name: "bold" | "italic" | "heading" | "blockquote";
  label: string;
  short: string;
}) {
  const active = editor?.isActive(name) ?? false;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (!editor) return;
        const chain = editor.chain().focus();
        if (name === "bold") chain.toggleBold().run();
        else if (name === "italic") chain.toggleItalic().run();
        else if (name === "heading") chain.toggleHeading({ level: 2 }).run();
        else chain.toggleBlockquote().run();
      }}
    >
      <span
        aria-hidden="true"
        style={
          name === "italic"
            ? { fontStyle: "italic" }
            : name === "bold"
              ? { fontWeight: 700 }
              : undefined
        }
      >
        {short}
      </span>
    </button>
  );
}

function clearNoteMark(editor: Editor, noteId: string) {
  const markType = editor.schema.marks.marginNote;
  if (!markType) return;
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = node.marks.find((item) => item.type === markType && item.attrs.noteId === noteId);
    if (mark) tr.removeMark(pos, pos + node.nodeSize, mark);
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}
