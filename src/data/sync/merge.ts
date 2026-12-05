import * as Y from "yjs";
import { decodeBase64, encodeBase64 } from "@/lib/base64";
import type { MarginNote } from "@/data/types";

/** Updates include deletes, even when both documents have the same state vector. */
export function applySidecar(doc: Y.Doc, state: string) {
  Y.applyUpdate(doc, decodeBase64(state));
}
export function mergeSidecars(first: string, second: string) {
  const doc = new Y.Doc();
  try {
    applySidecar(doc, first);
    applySidecar(doc, second);
    return encodeBase64(Y.encodeStateAsUpdate(doc));
  } finally {
    doc.destroy();
  }
}
export function joinNotes(main: MarginNote[], copy: MarginNote[]) {
  const known = new Set(main.map((n) => n.id));
  return [...main, ...copy.filter((n) => !known.has(n.id))];
}
export function originalName(copy: string) {
  const pattern = /^(.*?)(?: \d+| \(conflicted copy[^)]*\)| \(\d+\)|-conflict-[^.]+)(\..+)$/i;
  const match = pattern.exec(copy);
  return match ? match[1] + match[2] : null;
}
