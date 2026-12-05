import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { findMentions, type MentionEntry } from "@/data/mentions";

const key = new PluginKey("joy-mentions");

export function mentionExtension(getEntries: () => MentionEntry[], onOpen: (id: string) => void) {
  return Extension.create({
    name: "joyMentions",
    addProseMirrorPlugins() {
      return [
        new Plugin({
          key,
          state: {
            init(_config, state) {
              return decorate(state.doc, getEntries());
            },
            apply(tr, decorations, _oldState, state) {
              if (!tr.docChanged && !tr.getMeta("mentions-refresh")) return decorations;
              return decorate(state.doc, getEntries());
            },
          },
          props: {
            decorations(state) {
              return key.getState(state) ?? DecorationSet.empty;
            },
            handleClick(_view, _pos, event) {
              const target = event.target;
              if (!(target instanceof Element)) return false;
              const id = target.closest("[data-entry-id]")?.getAttribute("data-entry-id");
              if (!id) return false;
              onOpen(id);
              return true;
            },
          },
        }),
      ];
    },
  });
}

function decorate(doc: import("@tiptap/pm/model").Node, entries: MentionEntry[]): DecorationSet {
  let text = "";
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (node.isText) {
      const value = node.text ?? "";
      for (let index = 0; index < value.length; index += 1) positions.push(pos + index);
      text += value;
    } else if (node.isBlock && text.length > 0 && !text.endsWith("\n")) {
      positions.push(-1);
      text += "\n";
    }
  });
  const decorations = findMentions(text, entries).flatMap((hit) => {
    const from = positions[hit.start];
    const last = positions[hit.end - 1];
    if (from === undefined || last === undefined || from < 0 || last < 0) return [];
    return [
      Decoration.inline(from, last + 1, {
        class: "mention",
        "data-entry-id": hit.entryId,
      }),
    ];
  });
  return DecorationSet.create(doc, decorations);
}
