import type { Editor } from "@tiptap/core";
import { SCRIPT_KINDS } from "@/data/screenplay";
import { scriptAt, setScriptKind } from "@/data/scriptLayout";

/** Says what the caret's paragraph is in a script, and changes it. */
export function ScriptBar({ editor }: { editor: Editor }) {
  const here = scriptAt(editor);
  return (
    <div className="script-bar">
      <div className="segmented" role="group" aria-label="Part of the script">
        {SCRIPT_KINDS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={here?.kind === id}
            // Speech needs someone to say it.
            disabled={
              !here || ((id === "dialogue" || id === "parenthetical") && here.speaking !== true)
            }
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setScriptKind(editor, id);
              editor.commands.focus();
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <span className="quiet script-hint">Tab changes the line</span>
    </div>
  );
}
