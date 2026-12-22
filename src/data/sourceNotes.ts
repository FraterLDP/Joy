import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { BookExport } from "./types";

/**
 * A numbered note is written where it belongs, in the sentence: ^[Smith, p. 4.]
 * An export takes it out, puts a number there, and prints the note at the back or the foot.
 */
export interface SourceNote {
  number: number;
  chapter: string;
  /** Markdown, as the writer typed it. */
  text: string;
}

/** Stand around a note's number in a scene's text until it is drawn. */
const OPEN = "\uE000";
const CLOSE = "\uE001";
export const NOTE_NUMBER = /\uE000(\d+)\uE001/u;

/** Where each note stands. Markdown writes the brackets with a backslash; the page does not. */
export function findNotes(text: string): { from: number; to: number; text: string }[] {
  const found: { from: number; to: number; text: string }[] = [];
  const opening = /\^\\?\[/gu;
  for (let match = opening.exec(text); match; match = opening.exec(text)) {
    let depth = 1;
    let at = opening.lastIndex;
    while (at < text.length && depth > 0) {
      if (text.startsWith("\n\n", at)) break;
      const escaped = text[at] === "\\";
      const char = escaped ? text[at + 1] : text[at];
      if (char === "[") depth += 1;
      if (char === "]") depth -= 1;
      if (depth === 0) {
        const to = at + (escaped ? 2 : 1);
        const inside = text.slice(opening.lastIndex, at).trim();
        if (inside) found.push({ from: match.index, to, text: inside });
        opening.lastIndex = to;
      }
      at += escaped ? 2 : 1;
    }
  }
  return found;
}

/** Takes the notes out of a book and leaves a number for each. Counted through the whole book. */
export function numberNotes(book: BookExport): { book: BookExport; notes: SourceNote[] } {
  const notes: SourceNote[] = [];
  const chapters = book.chapters.map((chapter) => ({
    ...chapter,
    scenes: chapter.scenes.map((scene) => {
      let body = "";
      let from = 0;
      for (const note of findNotes(scene.body)) {
        notes.push({ number: notes.length + 1, chapter: chapter.title, text: note.text });
        body += `${scene.body.slice(from, note.from)}${OPEN}${notes.length}${CLOSE}`;
        from = note.to;
      }
      return from ? { ...scene, body: body + scene.body.slice(from) } : scene;
    }),
  }));
  return notes.length ? { book: { ...book, chapters }, notes } : { book, notes };
}

/** The notes as a page of their own: the chapter's name, then its notes by number. */
export function notesPage(notes: SourceNote[]): string {
  return notes
    .map((note, index) => {
      const heading = note.chapter.trim() && note.chapter !== notes[index - 1]?.chapter;
      return `${heading ? `### ${note.chapter}\n\n` : ""}${note.number}\\. ${note.text}`;
    })
    .join("\n\n");
}

/** Shows a note on the page a little smaller, so the sentence around it still reads. */
export const SourceNotes = Extension.create({
  name: "sourceNotes",
  addProseMirrorPlugins() {
    const key = new PluginKey<DecorationSet>("sourceNotes");
    const decorate = (doc: Node) => {
      const out: Decoration[] = [];
      doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        const text = node.textBetween(0, node.content.size, "\n", "\uFFFC");
        for (const { from, to } of text.includes("^[") ? findNotes(text) : []) {
          out.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: "source-note" }));
        }
        return false;
      });
      return DecorationSet.create(doc, out);
    };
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
