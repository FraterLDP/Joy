import { describe, expect, it } from "vitest";
import { besideDocuments, type BesideNode } from "./splitPane";

const nodes: BesideNode[] = [
  { id: "book", kind: "book", title: "Book", parentId: null, order: 0 },
  { id: "ch2", kind: "chapter", title: "Later", parentId: "book", order: 1 },
  { id: "ch1", kind: "chapter", title: "Opening", parentId: "book", order: 0 },
  { id: "s2", kind: "scene", title: "Road", parentId: "ch2", order: 0 },
  { id: "s1", kind: "scene", title: "Harbor", parentId: "ch1", order: 0 },
];

describe("split pane", () => {
  it("offers the other scenes in reading order, then wiki pages", () => {
    const docs = besideDocuments(
      nodes,
      [
        { id: "s2", body: "The road." },
        { id: "s1", body: "The harbor." },
      ],
      [{ id: "ada", title: "Ada", body: "Keeps the lamp." }],
      "s1",
    );
    expect(docs.map((doc) => doc.title)).toEqual(["Road", "Ada"]);
    expect(docs[0]?.body).toBe("The road.");
    expect(docs.some((doc) => doc.id === "s1")).toBe(false);
  });
});
