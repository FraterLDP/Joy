import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { applySidecar, mergeSidecars, originalName } from "./merge";
import { markdownFromState, processConflict } from "./conflicts";
import { encodeBase64, decodeBase64 } from "@/lib/base64";

const encode = (doc: Y.Doc) => encodeBase64(Y.encodeStateAsUpdate(doc));
function paragraph(value: string) {
  const p = new Y.XmlElement("paragraph");
  const text = new Y.XmlText();
  text.insert(0, value);
  p.insert(0, [text]);
  return p;
}
function devices() {
  const a = new Y.Doc();
  a.getXmlFragment("default").insert(0, [paragraph("One"), paragraph("Two")]);
  const b = new Y.Doc();
  applySidecar(b, encode(a));
  return [a, b];
}
function text(doc: Y.Doc, idx: number) {
  return (doc.getXmlFragment("default").get(idx) as Y.XmlElement).get(0) as Y.XmlText;
}
describe("folder edits", () => {
  it("combines different paragraphs and regenerates readable Markdown", () => {
    const [a, b] = devices();
    text(a, 0).insert(3, " A");
    text(b, 1).insert(3, " B");
    const result = markdownFromState(mergeSidecars(encode(a), encode(b)));
    expect(result).toContain("One A");
    expect(result).toContain("Two B");
  });
  it("keeps concurrent insertions in the same paragraph", () => {
    const [a, b] = devices();
    text(a, 0).insert(1, "A");
    text(b, 0).insert(1, "B");
    const result = markdownFromState(mergeSidecars(encode(a), encode(b)));
    expect(result).toMatch(/O(AB|BA)ne/);
    expect(mergeSidecars(encode(a), encode(b))).toBe(mergeSidecars(encode(b), encode(a)));
  });
  it("preserves a paragraph deletion", () => {
    const [a, b] = devices();
    a.getXmlFragment("default").delete(0, 1);
    text(b, 1).insert(3, " B");
    expect(markdownFromState(mergeSidecars(encode(a), encode(b))).trim()).toBe("Two B");
  });
  it("finds known cloud filename patterns", () => {
    for (const copy of [
      "scene 2.yjs",
      "scene (1).yjs",
      "scene (conflicted copy from PC).yjs",
      "scene-conflict-PC.yjs",
    ])
      expect(originalName(copy)).toBe("scene.yjs");
    expect(originalName("scene.notes (1).json")).toBe("scene.notes.json");
    expect(originalName("scene.md")).toBeNull();
  });
  it("merges a scene sidecar conflict", () => {
    const [a, b] = devices();
    text(b, 0).insert(0, "Hello ");
    const merged = processConflict("book/scenes/id.yjs", encode(a), encode(b));
    expect(markdownFromState(merged!)).toContain("Hello One");
  });
  it("joins notes by stable id, retaining the main version of shared ids", () => {
    const notes = (ids: string[]) =>
      encodeBase64(
        new TextEncoder().encode(JSON.stringify({ notes: ids.map((id) => ({ id, body: id })) })),
      );
    const result = processConflict("id.notes.json", notes(["a", "b"]), notes(["b", "c"]));
    expect(
      JSON.parse(new TextDecoder().decode(decodeBase64(result!))).notes.map(
        (n: { id: string }) => n.id,
      ),
    ).toEqual(["a", "b", "c"]);
  });
  it("leaves a board conflict for the writer", () =>
    expect(processConflict("plot/board.json", "main", "copy")).toBeNull());
});
