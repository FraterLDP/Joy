import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { markLength, scriptKinds, withKind, type ScriptKind } from "./screenplay";

/** The page's paragraphs with where each begins and what it is. */
function paragraphsOf(doc: Node) {
  const list: { pos: number; node: Node; text: string }[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name === "paragraph") {
      list.push({ pos, node, text: node.textBetween(0, node.content.size, "\n", "\uFFFC") });
    }
  });
  const kinds = scriptKinds(list.map((item) => item.text));
  return list.map((item, index) => ({ ...item, kind: kinds[index]!, before: kinds[index - 1] }));
}

function decorate(doc: Node): DecorationSet {
  const out: Decoration[] = [];
  for (const { pos, node, text, kind } of paragraphsOf(doc)) {
    out.push(Decoration.node(pos, pos + node.nodeSize, { class: `script-${kind}` }));
    const mark = markLength(text);
    if (mark) out.push(Decoration.inline(pos + 1, pos + 1 + mark, { class: "script-mark" }));
  }
  return DecorationSet.create(doc, out);
}

/** The paragraph the caret is in, and whether someone is speaking there. */
export function scriptAt(editor: Editor) {
  const { from } = editor.state.selection;
  const here = paragraphsOf(editor.state.doc).find(
    (item) => from >= item.pos && from <= item.pos + item.node.nodeSize,
  );
  if (!here) return null;
  return { ...here, speaking: here.before === "character" || here.before === "parenthetical" };
}

/** Makes the caret's paragraph this kind, touching only the mark around its words. */
export function setScriptKind(editor: Editor, kind: ScriptKind): boolean {
  const here = scriptAt(editor);
  if (!here) return false;
  const next = withKind(here.text, kind, here.speaking);
  if (next === here.text) return true;
  const words = here.text.slice(markLength(here.text)).replace(/^\((.*)\)$/su, "$1");
  const oldAt = here.text.indexOf(words);
  const newAt = next.indexOf(words);
  const start = here.pos + 1;
  const end = start + here.text.length;
  const tr = editor.state.tr;
  const after = next.slice(newAt + words.length);
  tr.delete(start + oldAt + words.length, end);
  if (after) tr.insertText(after, start + oldAt + words.length);
  tr.delete(start, start + oldAt);
  if (newAt > 0) tr.insertText(next.slice(0, newAt), start);
  editor.view.dispatch(tr);
  if (kind === "parenthetical" && !words) editor.commands.setTextSelection(start + 1);
  return true;
}

/** Tab goes to the kind a writer most often wants next. */
const NEXT: Record<ScriptKind, ScriptKind> = {
  action: "character",
  character: "transition",
  transition: "heading",
  heading: "action",
  centered: "action",
  dialogue: "parenthetical",
  parenthetical: "dialogue",
};

/** Sets each paragraph of a script where it stands on the page, as the writer types. */
export const ScriptLayout = Extension.create({
  name: "scriptLayout",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const here = scriptAt(this.editor);
        return here ? setScriptKind(this.editor, NEXT[here.kind]) : false;
      },
    };
  },
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("scriptLayout");
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, old) => (tr.docChanged ? decorate(tr.doc) : old),
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
