import { Mark, mergeAttributes } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  prosemirrorJSONToYXmlFragment,
  yUndoPluginKey,
  yXmlFragmentToProsemirrorJSON,
} from "@tiptap/y-tiptap";
import * as Y from "yjs";
import type { MentionEntry } from "@/data/mentions";
import { stripNoteMarkup } from "@/data/notes";
import { buildIgnoredSet } from "@/data/proofread";
import { getSpellcheckerSync, loadSpellchecker, type Spellchecker } from "@/data/spellcheck";
import type { MarginNote, SceneContent, SpellingVariety } from "@/data/types";
import { typewriterDelta } from "@/data/typewriter";
import { countWords } from "@/data/words";
import { encodeBase64 } from "@/lib/base64";
import { documentFromSidecar, sameText } from "@/data/sidecar";
import { dismiss } from "@/data/proofreadDismissed";
import { grammarFor, onGrammar, wantGrammar } from "@/modules/proofread/grammarClient";
import { ProofreadPopover } from "@/modules/proofread/ProofreadPopover";
import {
  PROOFREAD_REFRESH,
  proofreadExtension,
  type DocProofreadIssue,
} from "@/modules/proofread/proofreadExtension";
import { mentionExtension } from "@/modules/world/mentions";
import { registerEditor, registerSplitReader } from "@/state/editorBridge";
import { useUi } from "@/state/ui";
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
  const [sidecar] = useState(() => documentFromSidecar(scene.yjsBase64));
  const ydoc = sidecar.doc;
  const [notes, setNotes] = useState(scene.notes);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const notesRef = useRef(notes);
  const columnRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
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
  const [spellchecker, setSpellchecker] = useState<Spellchecker | null>(() =>
    getSpellcheckerSync(spelling),
  );
  const [activeIssue, setActiveIssue] = useState<{
    issue: DocProofreadIssue;
    position: { left: number; top: number };
    focusMenu: boolean;
  } | null>(null);
  const ignoredSet = buildIgnoredSet(dictionary, mentions);
  const ignoredVersion = JSON.stringify([dictionary, mentions.map((m) => [m.name, m.aliases])]);
  const proofreadBox = useRef({
    enabled: liveProofreading,
    spellchecker,
    ignored: ignoredSet,
    ignoredVersion,
    openIssue: (_issue: DocProofreadIssue, _focusMenu: boolean) => {
      void _issue;
      void _focusMenu;
    },
    dismiss: () => setActiveIssue(null),
  });
  const timer = useRef(0);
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

  useEffect(() => {
    if (!liveProofreading) return;
    let active = true;
    void loadSpellchecker(spelling)
      .then((loaded) => {
        if (active) setSpellchecker(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [liveProofreading, spelling]);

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
      // Read after render, when ProseMirror asks for decorations.
      // eslint-disable-next-line react-hooks/refs
      proofreadExtension({
        getEnabled: () => proofreadBox.current.enabled,
        getSpellchecker: () => proofreadBox.current.spellchecker,
        getIgnored: () => proofreadBox.current.ignored,
        getIgnoredVersion: () => proofreadBox.current.ignoredVersion,
        grammar: { find: grammarFor, want: wantGrammar, subscribe: onGrammar },
        onActivate: (issue, focusMenu) => proofreadBox.current.openIssue(issue, focusMenu),
        onDismiss: () => proofreadBox.current.dismiss(),
      }),
    ],
    editorProps: {
      attributes: { class: "manuscript", "aria-label": "Manuscript", spellcheck: "false" },
    },
    onSelectionUpdate: ({ editor: current }) => placeBar(current),
    onFocus: ({ editor: current }) => placeBar(current),
    onBlur: ({ event }) => {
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
          const json = created.markdown.parse(scene.body);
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
        if (json) prosemirrorJSONToYXmlFragment(created.schema, json, fragment);
        else created.commands.setContent(scene.body, { contentType: "markdown" });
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

  useEffect(() => {
    proofreadBox.current.enabled = liveProofreading;
    proofreadBox.current.spellchecker = spellchecker;
    proofreadBox.current.ignored = ignoredSet;
    proofreadBox.current.ignoredVersion = ignoredVersion;
    proofreadBox.current.openIssue = (issue, focusMenu) => {
      const column = columnRef.current;
      if (!editor || !column) return;
      const start = editor.view.coordsAtPos(issue.from);
      const end = editor.view.coordsAtPos(issue.to);
      const box = column.getBoundingClientRect();
      const rawLeft = (start.left + end.right) / 2 - box.left;
      const left = Math.min(Math.max(rawLeft, 130), Math.max(130, box.width - 130));
      setActiveIssue({
        issue,
        position: { left, top: end.bottom - box.top + 6 },
        focusMenu,
      });
    };
  });

  useEffect(() => {
    if (!editor) return;
    editor.view.dispatch(editor.state.tr.setMeta(PROOFREAD_REFRESH, true));
  }, [editor, liveProofreading, spellchecker, ignoredVersion]);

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

  const selected = editor ? !editor.state.selection.empty : false;

  return (
    <>
      <div className="page-column" ref={columnRef}>
        {header}
        <EditorContent editor={editor} />
        {activeIssue && editor && liveProofreading ? (
          <ProofreadPopover
            editor={editor}
            issue={activeIssue.issue}
            position={activeIssue.position}
            focusOnOpen={activeIssue.focusMenu}
            spellchecker={spellchecker}
            onApply={(replacement) => {
              const { replaceFrom, replaceTo } = activeIssue.issue;
              // Match the apostrophes the scene already uses.
              const fixed = editor.state.doc.textContent.includes("’")
                ? replacement.replace(/'/g, "’")
                : replacement;
              setActiveIssue(null);
              const undoState = yUndoPluginKey.getState(editor.state) as
                { undoManager?: { stopCapturing: () => void } } | undefined;
              undoState?.undoManager?.stopCapturing();
              editor.view.dispatch(editor.state.tr.insertText(fixed, replaceFrom, replaceTo));
              undoState?.undoManager?.stopCapturing();
              editor.commands.focus();
            }}
            onIgnore={(word) => {
              setActiveIssue(null);
              onIgnoreWord?.(word);
              editor.commands.focus();
            }}
            onDismissOnce={() => {
              dismiss(activeIssue.issue.dismissKey);
              setActiveIssue(null);
              editor.view.dispatch(editor.state.tr.setMeta(PROOFREAD_REFRESH, true));
              editor.commands.focus();
            }}
            onClose={(returnFocus) => {
              setActiveIssue(null);
              if (returnFocus) editor.commands.focus();
            }}
          />
        ) : null}
        {bar && selected ? (
          <div
            ref={barRef}
            className="format-float"
            role="toolbar"
            aria-label="Formatting"
            style={{ left: bar.left, top: bar.top }}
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
      {showMargin ? (
        <aside className="margin" aria-label={notesEnabled ? "Margin notes" : "Margin"}>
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
