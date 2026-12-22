import { useEffect, useMemo, useRef } from "react";
import type { Editor } from "@tiptap/react";
import type { Spellchecker } from "@/data/spellcheck";
import type { DocProofreadIssue } from "./proofreadExtension";

export interface ProofreadPopoverProps {
  editor: Editor;
  issue: DocProofreadIssue;
  position: { left: number; top: number };
  focusOnOpen: boolean;
  spellchecker: Spellchecker | null;
  onApply: (replacement: string) => void;
  onIgnore: (word: string) => void;
  onDismissOnce: () => void;
  onClose: (returnFocus: boolean) => void;
}

const LABELS = {
  spelling: { badge: "Spelling", dialog: "Spelling suggestions" },
  punctuation: { badge: "Punctuation", dialog: "Punctuation suggestion" },
  grammar: { badge: "Grammar", dialog: "Grammar suggestions" },
} as const;

export function ProofreadPopover({
  editor,
  issue,
  position,
  focusOnOpen,
  spellchecker,
  onApply,
  onIgnore,
  onDismissOnce,
  onClose,
}: ProofreadPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  const suggestions = useMemo(() => {
    if (issue.kind === "punctuation") {
      return issue.replacement !== undefined ? [issue.replacement] : [];
    }
    if (issue.kind === "grammar") return issue.replacements ?? [];
    return spellchecker ? spellchecker.suggest(issue.word, 5) : [];
  }, [issue, spellchecker]);

  const punctuationPreview = useMemo(() => {
    if (issue.kind !== "punctuation" || issue.replacement === undefined) return "";
    const doc = editor.state.doc;
    const contextFrom = Math.max(0, issue.from - 12);
    const contextTo = Math.min(doc.content.size, issue.to + 12);
    const before = doc.textBetween(contextFrom, issue.replaceFrom, " ");
    const after = doc.textBetween(issue.replaceTo, contextTo, " ");
    return `${before}${issue.replacement}${after}`.trim();
  }, [editor, issue]);

  useEffect(() => {
    if (!focusOnOpen) return;
    const first = panelRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus();
  }, [focusOnOpen, issue.id]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-proofread-id]")) return;
      onClose(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [onClose]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = Array.from(
        panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
      );
      if (buttons.length === 0) return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = index < 0 ? 0 : (index + step + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  }

  return (
    <div
      ref={panelRef}
      className="proofread-popover"
      role="dialog"
      aria-label={LABELS[issue.kind].dialog}
      style={{ left: position.left, top: position.top }}
      onKeyDown={onKeyDown}
    >
      <div className="proofread-head">
        <span className={`proofread-badge ${issue.kind}`}>{LABELS[issue.kind].badge}</span>
        <span className="quiet">{issue.reason}</span>
      </div>

      {issue.kind === "punctuation" ? (
        <div className="proofread-actions">
          <button
            type="button"
            className="menu-item proofread-choice"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onApply(issue.replacement ?? "")}
          >
            <span>
              {issue.replacement === " "
                ? "Insert space"
                : issue.replacement === ""
                  ? "Remove extra space"
                  : "Insert period"}
            </span>
            {punctuationPreview ? <span className="hint">{punctuationPreview}</span> : null}
          </button>
        </div>
      ) : (
        <div className="proofread-actions">
          {suggestions.length > 0 ? (
            suggestions.map((word) => (
              <button
                key={word}
                type="button"
                className="menu-item proofread-choice"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onApply(word)}
              >
                <span>{word || `Remove “${issue.word}”`}</span>
              </button>
            ))
          ) : (
            <p className="quiet proofread-none">No suggestions</p>
          )}
        </div>
      )}
      <div className="menu-sep" />
      <div className="proofread-actions">
        <button
          type="button"
          className="menu-item"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onDismissOnce}
        >
          Ignore here
        </button>
        {issue.kind === "spelling" ? (
          <button
            type="button"
            className="menu-item"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onIgnore(issue.word)}
          >
            Ignore “{issue.word}” in project
          </button>
        ) : null}
      </div>

      <div className="proofread-foot">
        <span className="quiet">Alt+. open · Esc close</span>
        <button
          type="button"
          className="texty"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onClose(true)}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}
