import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { GrammarIssue } from "@/data/grammar";
import {
  capitalisedWords,
  likelyNames,
  proofreadText,
  withGrammar,
  type CapitalisedWord,
  type ProofreadIssue,
} from "@/data/proofread";
import { dismissKey, isDismissed } from "@/data/proofreadDismissed";
import type { Spellchecker } from "@/data/spellcheck";

export interface DocProofreadIssue extends ProofreadIssue {
  id: string;
  /** Names this one finding, so the writer can wave it away. */
  dismissKey: string;
}

interface ProofreadPluginState {
  decorations: DecorationSet;
  issues: DocProofreadIssue[];
}

export const PROOFREAD_KEY = new PluginKey<ProofreadPluginState>("joy-proofread");
export const PROOFREAD_REFRESH = "joy-proofread-refresh";
const PROOFREAD_SET = "joy-proofread-set";
const MAX_ISSUES = 1200;
const DEBOUNCE_MS = 180;

export interface ProofreadExtensionOptions {
  getEnabled: () => boolean;
  getSpellchecker: () => Spellchecker | null;
  getIgnored: () => ReadonlySet<string>;
  getIgnoredVersion: () => string;
  grammar: {
    find: (text: string) => GrammarIssue[] | undefined;
    want: (texts: string[]) => void;
    subscribe: (listener: () => void) => () => void;
  };
  onActivate: (issue: DocProofreadIssue, focusMenu: boolean) => void;
  onDismiss: () => void;
}

export function getProofreadIssues(state: EditorState): DocProofreadIssue[] {
  return PROOFREAD_KEY.getState(state)?.issues ?? [];
}

export function proofreadExtension(options: ProofreadExtensionOptions) {
  let blockCache = new WeakMap<ProseMirrorNode, ProofreadIssue[]>();
  let cacheKey = "";
  let cacheSpell: Spellchecker | null = null;
  const blockTexts = new WeakMap<
    ProseMirrorNode,
    { text: string; offsets: number[]; names: CapitalisedWord[] }
  >();

  /** The words of a block, and where each letter sits. -1 marks code, which is not checked. */
  const readBlock = (node: ProseMirrorNode) => {
    const known = blockTexts.get(node);
    if (known) return known;
    let text = "";
    const offsets: number[] = [];
    node.forEach((child, offset) => {
      if (child.type.name === "hardBreak") {
        // Without this the words on either side of the break would run together.
        text += "\n";
        offsets.push(offset);
        return;
      }
      if (!child.isText) return;
      const value = child.text ?? "";
      const isCode = child.marks.some((mark) => mark.type.spec.code);
      for (let i = 0; i < value.length; i += 1) {
        offsets.push(isCode ? -1 : offset + i);
        text += isCode ? " " : value[i];
      }
    });
    // The chapter page starts each scene with a boundary line. It is not prose.
    text = text.replace(/^[ \t]*::: joy-scene .*$/gmu, (line, at: number) => {
      offsets.fill(-1, at, at + line.length);
      return " ".repeat(line.length);
    });
    const read = { text, offsets, names: capitalisedWords(text) };
    blockTexts.set(node, read);
    return read;
  };

  const compute = (state: Pick<EditorState, "doc" | "selection">): ProofreadPluginState => {
    const { doc } = state;
    if (!options.getEnabled()) {
      return { decorations: DecorationSet.empty, issues: [] };
    }
    const spell = options.getSpellchecker();
    const blocks: CapitalisedWord[][] = [];
    doc.descendants((node) => {
      if (node.type.spec.code) return false;
      if (!node.isTextblock) return true;
      blocks.push(readBlock(node).names);
      return false;
    });
    const names = likelyNames(blocks);
    const ignored = new Set([...options.getIgnored(), ...names]);
    const nextKey = `${spell ? "1" : "0"}:${options.getIgnoredVersion()}:${[...names].sort().join()}`;
    if (nextKey !== cacheKey || spell !== cacheSpell) {
      cacheSpell = spell;
      blockCache = new WeakMap<ProseMirrorNode, ProofreadIssue[]>();
      cacheKey = nextKey;
    }

    const wordCache = new Map<string, boolean>();
    const decorations: Decoration[] = [];
    const issues: DocProofreadIssue[] = [];
    const unread: { text: string; distance: number }[] = [];

    doc.descendants((node, pos, parent) => {
      if (issues.length >= MAX_ISSUES) return false;
      if (node.type.spec.code) return false;
      if (!node.isTextblock) return true;

      const { text, offsets } = readBlock(node);
      if (!text.trim()) return false;
      const positions = offsets.map((offset) => (offset < 0 ? -1 : pos + 1 + offset));

      let blockIssues = blockCache.get(node);
      if (!blockIssues) {
        blockIssues = proofreadText(
          text,
          spell,
          ignored,
          wordCache,
          node.type.name === "paragraph" && parent?.type.name !== "listItem",
        );
        blockCache.set(node, blockIssues);
      }

      let grammar: GrammarIssue[] = [];
      if (node.type.name === "paragraph") {
        const found = options.grammar.find(text);
        if (found) grammar = found;
        else unread.push({ text, distance: Math.abs(state.selection.head - pos) });
      }

      for (const item of withGrammar(blockIssues, grammar, text, ignored)) {
        if (issues.length >= MAX_ISSUES) break;
        const from = positions[item.from];
        const last = positions[item.to - 1];
        if (from === undefined || last === undefined || from < 0 || last < 0) continue;
        const to = last + 1;
        if (to <= from) continue;

        let replaceFrom: number;
        let replaceTo: number;
        if (item.replaceFrom === item.replaceTo) {
          if (item.replaceFrom < positions.length && positions[item.replaceFrom]! >= 0) {
            replaceFrom = positions[item.replaceFrom]!;
          } else if (item.replaceFrom > 0 && positions[item.replaceFrom - 1]! >= 0) {
            replaceFrom = positions[item.replaceFrom - 1]! + 1;
          } else {
            continue;
          }
          replaceTo = replaceFrom;
        } else {
          const rf = positions[item.replaceFrom];
          const rl = positions[item.replaceTo - 1];
          if (rf === undefined || rl === undefined || rf < 0 || rl < 0) continue;
          replaceFrom = rf;
          replaceTo = rl + 1;
        }

        const key = dismissKey(item.kind, text, item.from, item.to);
        if (isDismissed(key)) continue;
        const id = `${item.kind}:${replaceFrom}:${replaceTo}`;
        const docIssue: DocProofreadIssue = {
          ...item,
          id,
          dismissKey: key,
          from,
          to,
          replaceFrom,
          replaceTo,
        };
        issues.push(docIssue);
        decorations.push(
          Decoration.inline(from, to, {
            class: `proofread-${item.kind}`,
            "data-proofread-id": id,
            "data-proofread-kind": item.kind,
          }),
        );
      }
      return false;
    });

    // The paragraph being written is read first.
    unread.sort((a, b) => a.distance - b.distance);
    options.grammar.want(unread.map((item) => item.text));

    return {
      decorations: DecorationSet.create(doc, decorations),
      issues,
    };
  };

  return Extension.create({
    name: "joyProofread",
    addProseMirrorPlugins() {
      let timer = 0;
      let pending = false;

      return [
        new Plugin<ProofreadPluginState>({
          key: PROOFREAD_KEY,
          state: {
            init(_config, state) {
              return compute(state);
            },
            apply(tr, prev, _oldState, state) {
              const computed = tr.getMeta(PROOFREAD_SET) as ProofreadPluginState | undefined;
              if (computed) return computed;
              if (tr.getMeta(PROOFREAD_REFRESH)) return compute(state);
              if (!tr.docChanged) return prev;
              if (!options.getEnabled()) {
                return { decorations: DecorationSet.empty, issues: [] };
              }
              const decorations = prev.decorations.map(tr.mapping, tr.doc);
              const issues: DocProofreadIssue[] = [];
              for (const issue of prev.issues) {
                const from = tr.mapping.map(issue.from, 1);
                const to = tr.mapping.map(issue.to, -1);
                if (to <= from) continue;
                const replaceFrom = tr.mapping.map(issue.replaceFrom, 1);
                const replaceTo =
                  issue.replaceFrom === issue.replaceTo
                    ? replaceFrom
                    : tr.mapping.map(issue.replaceTo, -1);
                if (replaceTo < replaceFrom) continue;
                const currentText = state.doc.textBetween(from, to, " ");
                if (currentText !== issue.word) continue;
                issues.push({
                  ...issue,
                  id: `${issue.kind}:${replaceFrom}:${replaceTo}`,
                  from,
                  to,
                  replaceFrom,
                  replaceTo,
                });
              }
              return { decorations, issues };
            },
          },
          view(editorView) {
            const runScan = () => {
              pending = false;
              const next = compute(editorView.state);
              editorView.dispatch(editorView.state.tr.setMeta(PROOFREAD_SET, next));
            };
            // While the writer types, the scan that follows picks the results up.
            const unsubscribe = options.grammar.subscribe(() => {
              if (!pending && options.getEnabled()) runScan();
            });
            return {
              update(view, prevState) {
                if (view.state.doc === prevState.doc) return;
                options.onDismiss();
                if (!options.getEnabled()) return;
                pending = true;
                window.clearTimeout(timer);
                timer = window.setTimeout(runScan, DEBOUNCE_MS);
              },
              destroy() {
                unsubscribe();
                window.clearTimeout(timer);
              },
            };
          },
          props: {
            decorations(state) {
              return PROOFREAD_KEY.getState(state)?.decorations ?? DecorationSet.empty;
            },
            handleClick(view, _pos, event) {
              if (!options.getEnabled()) return false;
              const target = event.target;
              if (!(target instanceof Element)) return false;
              const hit = target.closest("[data-proofread-id]");
              const id = hit?.getAttribute("data-proofread-id");
              if (!id) {
                options.onDismiss();
                return false;
              }
              const issue = PROOFREAD_KEY.getState(view.state)?.issues.find(
                (item) => item.id === id,
              );
              if (!issue) return false;
              options.onActivate(issue, false);
              return false;
            },
            handleKeyDown(view, event) {
              if (!options.getEnabled()) return false;
              const trigger =
                (event.altKey || event.ctrlKey || event.metaKey) &&
                !event.shiftKey &&
                event.key === ".";
              if (!trigger) return false;
              event.preventDefault();
              if (pending) {
                window.clearTimeout(timer);
                pending = false;
                const fresh = compute(view.state);
                view.dispatch(view.state.tr.setMeta(PROOFREAD_SET, fresh));
              }
              const issues = PROOFREAD_KEY.getState(view.state)?.issues ?? [];
              if (issues.length === 0) return true;
              const head = view.state.selection.head;
              const current =
                issues.find((item) => head >= item.from && head <= item.to) ??
                issues.find((item) => item.from >= head) ??
                issues[0]!;
              options.onActivate(current, true);
              return true;
            },
          },
        }),
      ];
    },
  });
}
