import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ScriptLayout } from "@/data/scriptLayout";
import { SourceNotes } from "@/data/sourceNotes";
import { useForm } from "@/state/form";
import { SmartQuotes } from "@/data/smartQuotes";
import { SafeParagraph } from "@/data/safeParagraph";
import { useEffect, useRef, useState } from "react";
import { joinChapter, splitChapter, type ChapterPiece } from "@/data/chapterDraft";
import type { MarginNote, NodeMeta } from "@/data/types";
import { countWords } from "@/data/words";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { Pictured, takePictures } from "@/state/pictures";
import { useProofreading, type ProofreadingOptions } from "@/modules/proofread/useProofreading";
import { registerEditor } from "@/state/editorBridge";
import { useProject } from "@/state/project";

/** Puts the chapter on the page. Undo must stop here, not go back to an empty page. */
function showDraft(editor: Editor, draft: string) {
  editor
    .chain()
    .setMeta("addToHistory", false)
    .setContent(draft, { contentType: "markdown", emitUpdate: false })
    .run();
}

/**
 * One chapter as a single page. Each scene starts with a boundary line.
 * A save that cannot find every boundary writes nothing.
 */
export function ChapterEditor({
  path,
  chapterId,
  sceneNodes,
  proofreading: proofreadingOptions,
}: {
  path: string;
  chapterId: string;
  sceneNodes: NodeMeta[];
  proofreading: ProofreadingOptions;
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
  const dirtyRef = useRef(false);
  const savingRef = useRef<Promise<void>>(Promise.resolve());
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

  const script = useForm().id === "script";
  const columnRef = useRef<HTMLDivElement>(null);
  const proofreading = useProofreading(proofreadingOptions);
  const editor = useEditor({
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({ link: false, paragraph: false }),
      SafeParagraph,
      SmartQuotes,
      ...(script ? [ScriptLayout] : [SourceNotes]),
      Pictured,
      Markdown,
      Placeholder.configure({ placeholder: "This chapter has no scenes yet." }),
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
        "aria-label": "Chapter",
        spellcheck: "false",
      },
    },
    onUpdate: () => {
      markDirty();
      dirtyRef.current = true;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void saveRef.current(null), 700);
    },
  });

  proofreading.useEditorMarks(editor, columnRef);

  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    let active = true;
    readyRef.current = false;
    void load().then((draft) => {
      if (!active) return;
      showDraft(editor, draft);
      readyRef.current = true;
    });
    return () => {
      active = false;
    };
    // sceneNodes is a new array every render. The chapter id is the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, chapterId, path]);

  const save = (current: Editor | null = editor): Promise<void> => {
    const target = current ?? editorRef.current;
    if (!target || heldRef.current || !readyRef.current || !dirtyRef.current)
      return savingRef.current;
    const draft = target.getMarkdown();
    dirtyRef.current = false;
    // One save at a time, so each one compares against what the last one wrote.
    savingRef.current = savingRef.current.then(async () => {
      try {
        if (!(await write(draft))) dirtyRef.current = true;
      } catch (error) {
        dirtyRef.current = true;
        useProject.setState({ error: errorMessage(error) });
      }
      useProject.setState({ saveState: dirtyRef.current ? "dirty" : "saved" });
    });
    return savingRef.current;
  };

  /** Writes each scene that changed. False when some of the page did not reach the disk. */
  const write = async (draft: string): Promise<boolean> => {
    const pieces = piecesRef.current;
    if (pieces.length === 0) return true;
    const split = splitChapter(
      draft,
      pieces.map((piece) => piece.id),
    );
    if (!split.ok) {
      setNotice(split.reason);
      return false;
    }
    setNotice("");
    const client = await projectApi();
    let complete = true;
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
          const saved = await saveScene(piece.id, piece.body, words, null, notes, [previous.body]);
          if (!saved) {
            complete = false;
            continue;
          }
        }
        previous.body = piece.body;
      }
      if (titleChanged) {
        await renameNode(piece.id, title);
        previous.title = title;
      }
    }
    return complete;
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
            showDraft(editor, draft);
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
    <div className="page-column" ref={columnRef}>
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
      {proofreading.popover(editor)}
    </div>
  );
}
