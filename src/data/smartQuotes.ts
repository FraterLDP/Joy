import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { useUi } from "@/state/ui";

/** Words that begin with a dropped letter, so the mark before them is an apostrophe. */
const DROPPED = /(^|[\s“(—])‘(tis|twas|til|em|cause|round|bout|neath|gainst|\d0s)$/i;

/** What a typed quote or second hyphen should become, given the text before it in the paragraph. */
export function smartCharacter(
  before: string,
  typed: string,
): { back: number; text: string } | null {
  if (typed === "-") {
    return /[^-]-$/.test(before) ? { back: 1, text: "—" } : null;
  }
  const last = before.at(-1) ?? "";
  const starts = last === "" || /[\s([{“‘/]/.test(last);
  if (typed === '"') {
    if (starts) return { back: 0, text: "“" };
    const open = before.lastIndexOf("“") > before.lastIndexOf("”");
    // After a dash the line may be starting speech or breaking it off.
    return { back: 0, text: /[—–-]/.test(last) && !open ? "“" : "”" };
  }
  if (typed === "'") {
    const open = before.lastIndexOf("‘") > before.lastIndexOf("’");
    return { back: 0, text: starts || (/[—–]/.test(last) && !open) ? "‘" : "’" };
  }
  // The word is finished: ‘tis and ‘90s take an apostrophe.
  if (/[\s.,;:!?]/.test(typed)) {
    const match = DROPPED.exec(before);
    if (match) {
      const word = match[2]!;
      return { back: word.length + 1, text: `’${word}${typed}` };
    }
  }
  return null;
}

/** Curly quotes and long dashes as the writer types. Pasted text and old pages are left alone. */
export const SmartQuotes = Extension.create({
  name: "smartQuotes",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleTextInput(view, from, to, typed) {
            if (typed.length !== 1 || !useUi.getState().smartQuotes || view.composing) return false;
            const { $from } = view.state.selection;
            if ($from.parent.type.spec.code || $from.marks().some((mark) => mark.type.spec.code)) {
              return false;
            }
            const start = $from.start();
            if (from < start) return false;
            const before = view.state.doc.textBetween(start, from, "\n", "\uFFFC");
            const change = smartCharacter(before, typed);
            if (!change) return false;
            view.dispatch(
              view.state.tr.insertText(change.text, from - change.back, to).scrollIntoView(),
            );
            return true;
          },
        },
      }),
    ];
  },
});
