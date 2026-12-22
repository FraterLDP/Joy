import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { SmartQuotes } from "@/data/smartQuotes";
import { SafeParagraph } from "@/data/safeParagraph";
import { useEffect, useRef } from "react";
import type { MentionEntry } from "@/data/mentions";
import { registerPending } from "@/state/editorBridge";
import { mentionExtension } from "./mentions";

export function ProseField({
  label,
  value,
  mentions,
  onChange,
}: {
  label: string;
  value: string;
  mentions: MentionEntry[];
  onChange: (markdown: string) => Promise<void>;
}) {
  const box = useRef({ mentions, onChange });
  const timer = useRef(0);
  const unlist = useRef<() => void>(() => undefined);
  useEffect(() => {
    box.current = { mentions, onChange };
  }, [mentions, onChange]);
  const editor = useEditor({
    immediatelyRender: true,
    content: value,
    contentType: "markdown",
    extensions: [
      StarterKit.configure({ link: false, paragraph: false }),
      SafeParagraph,
      Markdown,
      SmartQuotes,
      Placeholder.configure({ placeholder: "Write what is true, for now." }),
      mentionExtension(
        // eslint-disable-next-line react-hooks/refs
        () => box.current.mentions,
        () => undefined,
      ),
    ],
    editorProps: { attributes: { role: "textbox", "aria-multiline": "true", "aria-label": label } },
    onUpdate: ({ editor: current }) => {
      window.clearTimeout(timer.current);
      unlist.current();
      const save = () => {
        window.clearTimeout(timer.current);
        unlist.current();
        return box.current.onChange(current.getMarkdown());
      };
      unlist.current = registerPending(save);
      timer.current = window.setTimeout(() => void save(), 700);
    },
  });
  useEffect(() => {
    editor?.view.dispatch(editor.state.tr.setMeta("mentions-refresh", true));
  }, [mentions, editor]);
  return <EditorContent editor={editor} />;
}
