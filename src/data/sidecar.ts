import { withoutLeadEscapes } from "./safeParagraph";
import * as Y from "yjs";
import { decodeBase64 } from "@/lib/base64";

/** Line endings and blank space at either end are not a change to the prose. */
export function sameText(left: string, right: string): boolean {
  const clean = (text: string) => withoutLeadEscapes(text.replace(/\r\n/g, "\n")).trim();
  return clean(left) === clean(right);
}

export function documentFromSidecar(base64: string | null): { doc: Y.Doc; trusted: boolean } {
  if (!base64) return { doc: new Y.Doc(), trusted: false };
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, decodeBase64(base64));
    return { doc, trusted: true };
  } catch {
    return { doc: new Y.Doc(), trusted: false };
  }
}
