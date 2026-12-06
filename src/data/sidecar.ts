import * as Y from "yjs";
import { decodeBase64 } from "@/lib/base64";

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
