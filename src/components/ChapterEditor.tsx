import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";
import { joinChapter, splitChapter, type ChapterPiece } from "@/data/chapterDraft";
import type { MarginNote, NodeMeta } from "@/data/types";
import { countWords } from "@/data/words";
import { projectApi } from "@/persistence/api";
import { registerEditor } from "@/state/editorBridge";
import { useProject } from "@/state/project";

/**
 * One chapter as a single page. Each scene starts with a boundary line.
 * A save that cannot find every boundary writes nothing.
 */
export function ChapterEditor({
  path,
  chapterId,
  sceneNodes,
}: {
  path: string;
  chapterId: string;
  sceneNodes: NodeMeta[];
}) {
  const saveScene = useProject((state) => state.saveScene);
  const renameNode = useProject((state) => state.renameNode);
  const markDirty = useProject((state) => state.markDirty);
  const [notice, setNotice] = useState("");
  const piecesRef = useRef<ChapterPiece[]>([]);
  const notesRef = useRef(new Map<string, MarginNote[]>());
  const snapshotted = useRef(new Set<string>());
  const heldRef = useRef(false);
  const readyRef = useRef(false);
  const timer = useRef(0);
  const saveRef = useRef<(current: Editor | null) => Promise<void>>(async () => undefined);
  const editorRef = useRef<Editor | null>(null);

  const load = async () => {
    const client = await projectApi();
    const pieces: ChapterPiece[] = [];
    const notes = new Map<string, MarginNote[]>();
    for (const node of sceneNodes) {
      const scene = await client.readScene(path, node.id);
      pieces.push({ id: node.id, title: node.title, body: scene.body });
      notes.set(node.id, scene.notes);
    }
    piecesRef.current = pieces;
    notesRef.current = notes;
    return joinChapter(pieces);
  };

  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({ undoRedo: false, link: false }),
      Markdown,
      Placeholder.configure({ placeholder: "This chapter has no scenes yet." }),
    ],
    editorProps: {
      attributes: { class: "manuscript", "aria-label": "Chapter", spellcheck: "false" },
    },
    onUpdate: () => {
      markDirty();
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void saveRef.current(null), 700);
    },
  });

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let active = true;
    readyRef.current = false;
    void load().then((draft) => {
      if (!active) return;
      editor.commands.setContent(draft, { contentType: "markdown" });
      readyRef.current = true;
    });
    return () => {
      active = false;
    };
    // sceneNodes is a new array every render. The chapter id is the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, chapterId, path]);

  const save = async (current: Editor | null = editor) => {
    const target = current ?? editorRef.current;
    const pieces = piecesRef.current;
    if (!target || heldRef.current || !readyRef.current || pieces.length === 0) return;
    const split = splitChapter(
      target.getMarkdown(),
      pieces.map((piece) => piece.id),
    );
    if (!split.ok) {
      setNotice(split.reason);
      return;
    }
    setNotice("");
    const client = await projectApi();
    for (const piece of split.scenes) {
      const previous = pieces.find((item) => item.id === piece.id);
      const node = sceneNodes.find((item) => item.id === piece.id);
      if (!previous || !node) continue;
      const title = piece.title.trim() || previous.title;
      const bodyChanged = piece.body !== previous.body;
      const titleChanged = title !== previous.title;
      if (!bodyChanged && !titleChanged) continue;
      const notes = notesRef.current.get(piece.id) ?? [];
      if (bodyChanged) {
        const words = countWords(piece.body);
        if (!snapshotted.current.has(piece.id)) {
          const replaced = await client.replaceSceneText(
            path,
            piece.id,
            piece.body,
            words,
            notes,
            { ...node, title },
            "Before chapter edit",
          );
          snapshotted.current.add(piece.id);
          notesRef.current.set(piece.id, replaced.notes);
        } else {
          await saveScene(piece.id, piece.body, words, null, notes);
        }
        previous.body = piece.body;
      }
      if (titleChanged) {
        await renameNode(piece.id, title);
        previous.title = title;
      }
    }
  };

  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (!editor) return;
    return registerEditor({
      sceneId: `chapter:${chapterId}`,
      covers: (sceneId) => piecesRef.current.some((piece) => piece.id === sceneId),
      flush: async () => {
        window.clearTimeout(timer.current);
        await saveRef.current(editor);
      },
      hold: (held) => {
        heldRef.current = held;
        if (held || !editor) return;
        heldRef.current = true;
        void load()
          .then((draft) => {
            editor.commands.setContent(draft, { contentType: "markdown" });
            snapshotted.current.clear();
          })
          .finally(() => {
            heldRef.current = false;
          });
      },
    });
    // The editor instance is stable for this chapter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, chapterId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveRef.current(editorRef.current);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer.current);
      void saveRef.current(editorRef.current);
    };
  }, []);

  return (
    <div className="page-column">
      <p className="quiet">
        Each scene starts with a line that begins <span className="kind">::: joy-scene</span>. Leave
        those lines in place. The text under a line is that scene.
      </p>
      {notice ? (
        <p role="alert" className="quiet">
          {notice}
        </p>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  );
}
