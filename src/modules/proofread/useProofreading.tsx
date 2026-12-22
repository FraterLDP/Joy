import type { Editor, Extension } from "@tiptap/core";
import { yUndoPluginKey } from "@tiptap/y-tiptap";
import { closeHistory } from "@tiptap/pm/history";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { MentionEntry } from "@/data/mentions";
import { buildIgnoredSet } from "@/data/proofread";
import { dismiss } from "@/data/proofreadDismissed";
import { getSpellcheckerSync, loadSpellchecker, type Spellchecker } from "@/data/spellcheck";
import type { SpellingVariety } from "@/data/types";
import { grammarFor, onGrammar, wantGrammar } from "./grammarClient";
import { ProofreadPopover } from "./ProofreadPopover";
import {
  PROOFREAD_REFRESH,
  proofreadExtension,
  type DocProofreadIssue,
} from "./proofreadExtension";

export interface ProofreadingOptions {
  enabled: boolean;
  dictionary: string[];
  spelling: SpellingVariety;
  mentions: MentionEntry[];
  onIgnoreWord?: (word: string) => void;
}

/**
 * Spelling, spacing, and grammar marks for a page of prose. Give `extension` to the editor,
 * then place what `popover` returns inside `column`, which the popover is positioned against.
 */
export function useProofreading({
  enabled,
  dictionary,
  spelling,
  mentions,
  onIgnoreWord,
}: ProofreadingOptions) {
  const [spellchecker, setSpellchecker] = useState<Spellchecker | null>(() =>
    getSpellcheckerSync(spelling),
  );
  const [active, setActive] = useState<{
    issue: DocProofreadIssue;
    position: { left: number; top: number };
    focusMenu: boolean;
  } | null>(null);
  const ignored = buildIgnoredSet(dictionary, mentions);
  const ignoredVersion = JSON.stringify([dictionary, mentions.map((m) => [m.name, m.aliases])]);
  const box = useRef({
    enabled,
    spellchecker,
    ignored,
    ignoredVersion,
    open: (_issue: DocProofreadIssue, _focusMenu: boolean) => {
      void _issue;
      void _focusMenu;
    },
  });
  // The box is read after render, when ProseMirror asks for decorations.
  // eslint-disable-next-line react-hooks/refs
  const [extension] = useState<Extension>(() =>
    proofreadExtension({
      getEnabled: () => box.current.enabled,
      getSpellchecker: () => box.current.spellchecker,
      getIgnored: () => box.current.ignored,
      getIgnoredVersion: () => box.current.ignoredVersion,
      grammar: { find: grammarFor, want: wantGrammar, subscribe: onGrammar },
      onActivate: (issue, focusMenu) => box.current.open(issue, focusMenu),
      onDismiss: () => setActive(null),
    }),
  );

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void loadSpellchecker(spelling)
      .then((loaded) => {
        if (current) setSpellchecker(loaded);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [enabled, spelling]);

  /** Keeps the marks in step with the settings. Call it once, after the editor is made. */
  const useEditorMarks = (editor: Editor | null, column: RefObject<HTMLElement | null>) => {
    useEffect(() => {
      box.current.enabled = enabled;
      box.current.spellchecker = spellchecker;
      box.current.ignored = ignored;
      box.current.ignoredVersion = ignoredVersion;
      box.current.open = (issue, focusMenu) => {
        if (!editor || !column.current) return;
        const start = editor.view.coordsAtPos(issue.from);
        const end = editor.view.coordsAtPos(issue.to);
        const page = column.current.getBoundingClientRect();
        const rawLeft = (start.left + end.right) / 2 - page.left;
        const left = Math.min(Math.max(rawLeft, 130), Math.max(130, page.width - 130));
        setActive({ issue, position: { left, top: end.bottom - page.top + 6 }, focusMenu });
      };
    });
    useEffect(() => {
      editor?.view.dispatch(editor.state.tr.setMeta(PROOFREAD_REFRESH, true));
      // The marks are drawn again when any of these change, though only the box is read.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editor, enabled, spellchecker, ignoredVersion]);
  };

  const popover = (editor: Editor | null): ReactNode =>
    active && editor && enabled ? (
      <ProofreadPopover
        editor={editor}
        issue={active.issue}
        position={active.position}
        focusOnOpen={active.focusMenu}
        spellchecker={spellchecker}
        onApply={(replacement) => {
          setActive(null);
          applyFix(editor, active.issue, replacement);
        }}
        onIgnore={(word) => {
          setActive(null);
          onIgnoreWord?.(word);
          editor.commands.focus();
        }}
        onDismissOnce={() => {
          dismiss(active.issue.dismissKey);
          setActive(null);
          editor.view.dispatch(editor.state.tr.setMeta(PROOFREAD_REFRESH, true));
          editor.commands.focus();
        }}
        onClose={(returnFocus) => {
          setActive(null);
          if (returnFocus) editor.commands.focus();
        }}
      />
    ) : null;

  return { extension, useEditorMarks, popover };
}

/** One fix is one step of undo, apart from the typing before and after it. */
function applyFix(editor: Editor, issue: DocProofreadIssue, replacement: string) {
  // Match the apostrophes the page already uses.
  const fixed = editor.state.doc.textContent.includes("’")
    ? replacement.replace(/'/g, "’")
    : replacement;
  const shared = yUndoPluginKey.getState(editor.state) as
    { undoManager?: { stopCapturing: () => void } } | undefined;
  shared?.undoManager?.stopCapturing();
  editor.view.dispatch(
    closeHistory(editor.state.tr).insertText(fixed, issue.replaceFrom, issue.replaceTo),
  );
  shared?.undoManager?.stopCapturing();
  editor.commands.focus();
}
