import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { punctuationSuggestions } from "@/data/punctuation";

export function PunctuationReview({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const doc = editor.state.doc;
  const suggestions = open ? collectSuggestions(editor) : [];

  return (
    <details className="margin-section" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Review punctuation</summary>
      {open ? (
        suggestions.length ? (
          <ul className="recent">
            {suggestions.map((item) => (
              <li key={item.from}>
                <p>{item.reason}</p>
                <p className="quiet">{item.excerpt}</p>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    if (editor.state.doc !== doc) return;
                    editor.view.dispatch(
                      editor.state.tr.insertText(item.replacement, item.from, item.to),
                    );
                    editor.commands.focus();
                  }}
                >
                  Apply spacing change
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiet">No comma or semicolon spacing changes found.</p>
        )
      ) : null}
    </details>
  );
}

function collectSuggestions(editor: Editor) {
  const found: Array<ReturnType<typeof punctuationSuggestions>[number] & { excerpt: string }> = [];
  editor.state.doc.descendants((node, position) => {
    if (node.type.spec.code) return false;
    if (!node.text || node.marks.some((mark) => mark.type.spec.code)) return;
    const text = node.text;
    for (const suggestion of punctuationSuggestions(text)) {
      found.push({
        ...suggestion,
        from: position + suggestion.from,
        to: position + suggestion.to,
        excerpt: text.slice(Math.max(0, suggestion.from - 24), suggestion.to + 24),
      });
    }
  });
  return found;
}
