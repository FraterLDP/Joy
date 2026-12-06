import { Mark, mergeAttributes } from "@tiptap/core";
import { Collaboration } from "@tiptap/extension-collaboration";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type { MentionEntry } from "@/data/mentions";
import { stripNoteMarkup } from "@/data/notes";
import type { MarginNote, SceneContent } from "@/data/types";
import { countWords } from "@/data/words";
import { decodeBase64, encodeBase64 } from "@/lib/base64";
import { mentionExtension } from "@/modules/world/mentions";
import { useUi } from "@/state/ui";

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
}: {
  scene: SceneContent;
  notesEnabled: boolean;
  mentions?: MentionEntry[];
  onOpenMention?: (id: string) => void;
  onSave: (
    id: string,
    body: string,
    words: number,
    yjsBase64: string,
    notes: MarginNote[],
  ) => Promise<void>;
  onDirty: () => void;
  onWords: (words: number) => void;
}) {
  const [ydoc] = useState(() => {
    const doc = new Y.Doc();
    if (scene.yjsBase64) Y.applyUpdate(doc, decodeBase64(scene.yjsBase64));
    return doc;
  });
  const [notes, setNotes] = useState(scene.notes);
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState(false);
  const notesRef = useRef(notes);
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
    onCreate: ({ editor: created }) => {
      if (
        !seeded.current &&
        !scene.yjsBase64 &&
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

  const save = async (current: Editor | null = editor) => {
    const target = current ?? editor;
    if (!target) return;
    const markdown = stripNoteMarkup(target.getMarkdown());
    const words = countWords(markdown);
    onWords(words);
    await onSave(
      scene.id,
      markdown,
      words,
      encodeBase64(Y.encodeStateAsUpdate(ydoc)),
      notesRef.current,
    );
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
      <div className="page-column">
        <div className="format-bar" role="toolbar" aria-label="Formatting">
          <FormatButton editor={editor} name="bold" label="Bold" />
          <FormatButton editor={editor} name="italic" label="Italic" />
          <FormatButton editor={editor} name="heading" label="Heading" />
          <FormatButton editor={editor} name="blockquote" label="Quote" />
          {notesEnabled ? (
            <button
              type="button"
              disabled={!selected}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setAsking(true);
                setDraft("");
              }}
            >
              Margin note
            </button>
          ) : null}
        </div>
        <EditorContent editor={editor} />
      </div>
      {notesEnabled ? (
        <aside className="margin" aria-label="Margin notes">
          <p className="kind">Margin</p>
          {asking && editor ? (
            <form
              className="note-card"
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
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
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
          {notes.map((note) => (
            <article className="note-card" key={note.id}>
              <p className="quiet">“{note.quote}”</p>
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
          ))}
          {notes.length === 0 && !asking ? (
            <p className="quiet">Select a sentence to leave a note in the margin.</p>
          ) : null}
        </aside>
      ) : null}
    </>
  );
}

function FormatButton({
  editor,
  name,
  label,
}: {
  editor: Editor | null;
  name: "bold" | "italic" | "heading" | "blockquote";
  label: string;
}) {
  const active = editor?.isActive(name) ?? false;
  return (
    <button
      type="button"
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
      {label}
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
