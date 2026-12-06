import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { encodeBase64 } from "@/lib/base64";
import { documentFromSidecar } from "./sidecar";

describe("documentFromSidecar", () => {
  it("keeps a valid sidecar and ignores a torn one", () => {
    const doc = new Y.Doc();
    doc.getText("body").insert(0, "kept");
    const encoded = encodeBase64(Y.encodeStateAsUpdate(doc));
    const opened = documentFromSidecar(encoded);
    expect(opened.trusted).toBe(true);
    expect(opened.doc.getText("body").toString()).toBe("kept");

    const torn = documentFromSidecar("!!!!not-base64");
    expect(torn.trusted).toBe(false);
    expect(torn.doc.getText("body").toString()).toBe("");
  });
});
