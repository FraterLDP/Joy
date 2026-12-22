import { Mark, mergeAttributes } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ScriptBar } from "@/components/ScriptBar";
import { ScriptLayout } from "@/data/scriptLayout";
import { SourceNotes } from "@/data/sourceNotes";
import { useForm } from "@/state/form";
import { SmartQuotes } from "@/data/smartQuotes";
import { SafeParagraph } from "@/data/safeParagraph";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import type { MentionEntry } from "@/data/mentions";
import { stripNoteMarkup } from "@/data/notes";
import type { MarginNote, SceneContent, SpellingVariety } from "@/data/types";
import { typewriterDelta } from "@/data/typewriter";
import { countWords } from "@/data/words";
import { encodeBase64 } from "@/lib/base64";
import { documentFromSidecar, sameText } from "@/data/sidecar";
import { Pictured, takePictures } from "@/state/pictures";
import { useProofreading } from "@/modules/proofread/useProofreading";
import { mentionExtension } from "@/modules/world/mentions";
import { keepPlace, placeIn } from "@/data/place";
import { anchorNotes } from "@/data/noteAnchors";
import { registerEditor, registerSplitReader } from "@/state/editorBridge";
import { useUi } from "@/state/ui";
import { selectedWord, WordFinder, type FoundWord } from "./WordFinder";
import { PunctuationReview } from "./PunctuationReview";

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
  liveProofreading = true,
  dictionary = [],
  spelling = "any",
  onIgnoreWord,
  onSave,
  onKeepVersion,
  onDirty,
  onWords,
  mentions = [],
  onOpenMention,
  header,
  marginTop,
  marginBottom,
  showMargin = true,
  phoneNotes,
  selectionAction,
}: {
  scene: SceneContent;
  notesEnabled: boolean;
  liveProofreading?: boolean;
  dictionary?: string[];
  spelling?: SpellingVariety;
  onIgnoreWord?: (word: string) => void;
  /** Shown above the page, inside the page column (the scene title). */
  header?: ReactNode;
  /** Shown in the right margin before the notes (continuity flags). */
  marginTop?: ReactNode;
  /** Shown in the right margin after the notes (Ask the margin, gentle offers). */
  marginBottom?: ReactNode;
  showMargin?: boolean;
  /** On a phone the margin is a sheet, and formatting is a bar above the keyboard. */
  phoneNotes?: { open: boolean; onOpen: (open: boolean) => void };
  selectionAction?: (text: string) => ReactNode;
  mentions?: MentionEntry[];
  onOpenMention?: (id: string) => void;
  onSave: (
    id: string,
    body: string,
    words: number,
    yjsBase64: string,
    notes: MarginNote[],
    known: string[],
  ) => Promise<boolean>;
  /** Keeps Joy's own text when the scene's file was changed by another program. */
  onKeepVersion: (id: string, body: string) => Promise<boolean>;
  onDirty: () => void;
  onWords: (words: number) => void;
}) {
  const form = useForm();
  const script = form.id === "script";
  const [sidecar] = useState(() => documentFromSidecar(scene.yjsBase64));
  const ydoc = sidecar.doc;
  const [notes, setNotes] = useState(scene.notes);
  const [focused, setFocused] = useState(false);
  const [thought, setThought] = useState("");
  const keyboard = useKeyboardHeight(phoneNotes !== undefined);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const notesRef = useRef(notes);
  const columnRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [finding, setFinding] = useState<FoundWord | null>(null);
  const [bar, setBar] = useState<{ left: number; top: number } | null>(null);
  const placeBar = (current: Editor) => {
    if (useUi.getState().typewriter) {
      const scroller = columnRef.current?.closest(".work");
      if (scroller instanceof HTMLElement) {
        try {
          const caret = current.view.coordsAtPos(current.state.selection.from);
          const box = scroller.getBoundingClientRect();
          const delta = typewriterDelta(caret.top, box.top, box.height);
          if (Math.abs(delta) >= 12) scroller.scrollBy({ top: delta });
        } catch {
          /* The caret is not on screen yet. */
        }
      }
    }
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
  /** Set while the scene is being changed from outside; the editor then doesn't save. */
  const heldRef = useRef(false);
  /** Set once the editor holds the scene's text. A save before then would write an empty page. */
  const readyRef = useRef(false);
  /** Set while the page holds something the disk does not. A clean page is never written. */
  const dirtyRef = useRef(false);
  /** The text last sent to the disk, or the page as it was opened. */
  const cleanRef = useRef<string | null>(null);
  /** What the file may hold if only Joy wrote it: the last saved text, and one that failed. */
  const knownRef = useRef([scene.body]);
  /** Joy's older text, waiting to be kept as a version before the sidecar is replaced. */
  const olderRef = useRef<string | null>(null);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
  const capture = useUi((state) => state.capture);
  const mentionBox = useRef({ entries: mentions, open: onOpenMention });
  const proofreading = useProofreading({
    enabled: liveProofreading,
    dictionary,
    spelling,
    mentions,
    onIgnoreWord,
  });
  const timer = useRef(0);
  const placeTimer = useRef(0);
  const saveRef = useRef<(editor: Editor | null) => Promise<void>>(async () => undefined);
  const schedule = () => {
    dirtyRef.current = true;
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
      StarterKit.configure({ undoRedo: false, link: false, paragraph: false }),
      SafeParagraph,
      SmartQuotes,
      ...(script ? [ScriptLayout] : [SourceNotes]),
      Pictured,
      Markdown,
      Placeholder.configure({
        placeholder: script ? "INT. A ROOM - DAY" : "The page is blank. Begin when you are ready.",
      }),
      Collaboration.configure({ document: ydoc }),
      MarginNoteMark,
      mentionExtension(
        // Read after render, when ProseMirror asks for decorations.
        // eslint-disable-next-line react-hooks/refs
        () => mentionBox.current.entries,
        // eslint-disable-next-line react-hooks/refs
        (id) => mentionBox.current.open?.(id),
      ),
      proofreading.extension,
    ],
    editorProps: {
      handlePaste: (_view, event) => takePictures(event.clipboardData),
      handleDrop: (view, event, _slice, moved) =>
        !moved &&
        takePictures(
          event.dataTransfer,
          view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos,
        ),
      attributes: {
        class: script ? "manuscript script" : "manuscript",
        "aria-label": "Manuscript",
        spellcheck: "false",
      },
    },
    onSelectionUpdate: ({ editor: current }) => {
      placeBar(current);
      if (readyRef.current && current.isFocused) {
        window.clearTimeout(placeTimer.current);
        const at = current.state.selection.head;
        placeTimer.current = window.setTimeout(() => keepPlace(scene.id, at), 400);
      }
    },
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
      const fragment = ydoc.getXmlFragment("default");
      const pageText = () =>
        stripNoteMarkup(created.markdown?.serialize(yXmlFragmentToProsemirrorJSON(fragment)) ?? "");
      // The Markdown file is the book. If another program changed it, the sidecar is out of date.
      if (created.markdown && sidecar.trusted) {
        const older = pageText();
        if (!sameText(older, scene.body)) {
          const json = anchorNotes(created.markdown.parse(scene.body), scene.notes);
          if (older.trim()) olderRef.current = older;
          ydoc.transact(() => {
            fragment.delete(0, fragment.length);
            prosemirrorJSONToYXmlFragment(created.schema, json, fragment);
          });
          onDirty();
          schedule();
        }
      }
      if (
        !seeded.current &&
        !sidecar.trusted &&
        scene.body.trim() &&
        created.getText().trim() === ""
      ) {
        seeded.current = true;
        // Write the text into the shared document itself. Setting the editor's content
        // here is undone moments later, when collaboration renders the (empty) document,
        // and the autosave then wipes the scene.
        const json = created.markdown?.parse(scene.body);
        if (json) {
          const page = anchorNotes(json, scene.notes);
          prosemirrorJSONToYXmlFragment(created.schema, page, fragment);
        } else created.commands.setContent(scene.body, { contentType: "markdown" });
      }
      cleanRef.current = pageText();
      readyRef.current = true;
      queueMicrotask(() => onWords(countWords(stripNoteMarkup(created.getMarkdown()))));
    },
    onUpdate: ({ editor: current }) => {
      queueMicrotask(() => {
        const markdown = stripNoteMarkup(current.getMarkdown());
        onWords(countWords(markdown));
        // The editor also reports updates that change no text, such as drawing the page.
        if (!readyRef.current || (!dirtyRef.current && markdown === cleanRef.current)) return;
        onDirty();
        schedule();
      });
    },
  });

  const save = (current: Editor | null = editor): Promise<void> => {
    const target = current ?? editor;
    if (!target || heldRef.current || !readyRef.current || !dirtyRef.current)
      return savingRef.current;
    // Read the page now. By the time an earlier save ends, the editor may be gone.
    const markdown = stripNoteMarkup(target.getMarkdown());
    const words = countWords(markdown);
    const state = encodeBase64(Y.encodeStateAsUpdate(ydoc));
    const savedNotes = notesRef.current;
    dirtyRef.current = false;
    cleanRef.current = markdown;
    onWords(words);
    savingRef.current = savingRef.current.then(async () => {
      if (olderRef.current !== null) {
        if (!(await onKeepVersion(scene.id, olderRef.current))) {
          dirtyRef.current = true;
          return;
        }
        olderRef.current = null;
      }
      const saved = await onSave(scene.id, markdown, words, state, savedNotes, knownRef.current);
      if (saved) {
        knownRef.current = [markdown];
      } else {
        dirtyRef.current = true;
        knownRef.current = [knownRef.current[0] ?? "", markdown];
      }
    });
    return savingRef.current;
  };
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(
    () =>
      registerEditor({
        sceneId: scene.id,
        flush: async () => {
          window.clearTimeout(timer.current);
          await saveRef.current(null);
        },
        hold: (held) => {
          heldRef.current = held;
        },
      }),
    [scene.id],
  );

  proofreading.useEditorMarks(editor, columnRef);

  // Opens the scene at the words that were asked for, or where the writer was.
  const seek = useUi((state) => (state.seek?.sceneId === scene.id ? state.seek.text : null));
  useEffect(() => {
    if (!editor) return;
    const at = placeIn(scene.id);
    if (seek === null && at === null) return;
    let frame = 0;
    let tries = 0;
    const show = () => {
      if (editor.isDestroyed) return;
      const found = seek === null ? null : findWords(editor, seek);
      // A page opened for the first time fills in a moment after its editor is there.
      if (seek !== null && !found && tries < 30) {
        tries += 1;
        frame = window.requestAnimationFrame(show);
        return;
      }
      if (seek !== null) useUi.getState().seekText(null);
      if (found) {
        editor.chain().setTextSelection(found).focus().scrollIntoView().run();
      } else if (at !== null && !editor.isFocused) {
        const end = editor.state.doc.content.size;
        editor.commands.setTextSelection(Math.min(at, Math.max(0, end - 1)));
        editor.commands.scrollIntoView();
      }
    };
    frame = window.requestAnimationFrame(show);
    return () => window.cancelAnimationFrame(frame);
  }, [editor, scene.id, seek]);

  useEffect(() => {
    if (!editor) return;
    return registerSplitReader(() => {
      const markdown = editor.markdown;
      if (!markdown) return null;
      const from = editor.state.selection.from;
      const end = editor.state.doc.content.size;
      return {
        sceneId: scene.id,
        head: stripNoteMarkup(markdown.serialize(editor.state.doc.cut(0, from).toJSON())),
        tail: stripNoteMarkup(markdown.serialize(editor.state.doc.cut(from, end).toJSON())),
      };
    });
  }, [editor, scene.id]);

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
    dirtyRef.current = true;
    void saveRef.current(editor);
  }, [capture, editor]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer.current);
      void save();
    };
    // The editor instance is stable for this scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const closeFinder = useCallback(() => setFinding(null), []);
  const selected = editor ? !editor.state.selection.empty : false;

  return (
    <>
      <div className="page-column" ref={columnRef}>
        {header}
        {script && editor ? <ScriptBar editor={editor} /> : null}
        <EditorContent editor={editor} />
        {proofreading.popover(editor)}
        {finding && editor ? (
          <WordFinder editor={editor} found={finding} onClose={closeFinder} />
        ) : null}
        {(phoneNotes ? focused : bar && selected) ? (
          <div
            ref={barRef}
            className={phoneNotes ? "phone-format" : "format-float"}
            role="toolbar"
            aria-label="Formatting"
            style={
              phoneNotes ? { bottom: keyboard || undefined } : { left: bar?.left, top: bar?.top }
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
            {script ? null : (
              <>
                <FormatButton editor={editor} name="heading" label="Heading" short="H" />
                <FormatButton editor={editor} name="blockquote" label="Quote" short="“ ”" />
              </>
            )}
            {form.notes && editor ? (
              <button
                type="button"
                title="A source or an aside, printed by number at the back"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => addSourceNote(editor)}
              >
                Numbered note
              </button>
            ) : null}
            {editor && selectedWord(editor) ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const word = selectedWord(editor);
                  const column = columnRef.current;
                  if (!word || !column) return;
                  const end = editor.view.coordsAtPos(word.to);
                  const box = column.getBoundingClientRect();
                  setFinding({
                    ...word,
                    left: Math.max(0, Math.min((bar?.left ?? 0) - 160, box.width - 320)),
                    top: end.bottom - box.top + 6,
                  });
                  setBar(null);
                }}
              >
                Synonyms
              </button>
            ) : null}
            {selectionAction && editor
              ? selectionAction(
                  editor.state.doc.textBetween(
                    editor.state.selection.from,
                    editor.state.selection.to,
                    "\n",
                  ),
                )
              : null}
            {notesEnabled ? (
              <button
                className="note-button"
                type="button"
                disabled={!selected}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setAsking(true);
                  phoneNotes?.onOpen(true);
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
      {showMargin && (!phoneNotes || phoneNotes.open) ? (
        <aside
          className={phoneNotes ? "phone-sheet" : "margin"}
          aria-label={notesEnabled ? "Margin notes" : "Margin"}
        >
          {phoneNotes ? (
            <button className="texty" type="button" onClick={() => phoneNotes.onOpen(false)}>
              Close notes
            </button>
          ) : null}
          {phoneNotes && notesEnabled ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!thought.trim()) return;
                useUi.getState().requestCapture(thought.trim());
                setThought("");
              }}
            >
              <label className="field">
                <span>Quick capture</span>
                <input
                  placeholder="A stray thought"
                  value={thought}
                  onChange={(event) => setThought(event.target.value)}
                />
              </label>
              <button className="ghost" type="submit" disabled={!thought.trim()}>
                Keep thought
              </button>
            </form>
          ) : null}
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
                dirtyRef.current = true;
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
                      dirtyRef.current = true;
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
          {editor ? <PunctuationReview editor={editor} /> : null}
          {marginBottom}
        </aside>
      ) : null}
    </>
  );
}

/** How much of the page the phone's keyboard covers. The bar for formatting sits just above it. */
function useKeyboardHeight(phone: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!phone || !view) return;
    const measure = () => setHeight(Math.max(0, window.innerHeight - view.height - view.offsetTop));
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [phone]);
  return height;
}

/** Where these words stand in the page, within one paragraph. */
function findWords(editor: Editor, words: string): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  editor.state.doc.descendants((node, position) => {
    if (found) return false;
    if (!node.isTextblock) return true;
    const at = node.textBetween(0, node.content.size, "\n", "\uFFFC").indexOf(words);
    if (at >= 0) found = { from: position + 1 + at, to: position + 1 + at + words.length };
    return false;
  });
  return found;
}

/** Puts an empty note after the selected words, with the caret inside it. */
function addSourceNote(editor: Editor) {
  const at = editor.state.selection.to;
  editor.chain().focus().insertContentAt(at, { type: "text", text: "^[]" }).run();
  editor.commands.setTextSelection(at + 2);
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
