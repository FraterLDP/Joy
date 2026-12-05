import { describe, expect, it } from "vitest";
import { applyMove, planMove } from "./tree";
import type { NodeMeta } from "./types";

function node(
  partial: Pick<NodeMeta, "id" | "kind" | "parentId" | "order"> & { title?: string },
): NodeMeta {
  return {
    title: partial.title ?? partial.id,
    wordCount: 0,
    path: `${partial.id}.md`,
    ...partial,
  };
}

const tree: NodeMeta[] = [
  node({ id: "s", kind: "series", parentId: null, order: 0 }),
  node({ id: "b1", kind: "book", parentId: "s", order: 0 }),
  node({ id: "b2", kind: "book", parentId: "s", order: 1 }),
  node({ id: "c1", kind: "chapter", parentId: "b1", order: 0 }),
  node({ id: "c2", kind: "chapter", parentId: "b2", order: 0 }),
  node({ id: "a", kind: "scene", parentId: "c1", order: 0, title: "Alpha" }),
  node({ id: "b", kind: "scene", parentId: "c1", order: 1, title: "Beta" }),
  node({ id: "c", kind: "scene", parentId: "c2", order: 0, title: "Gamma" }),
];

describe("planMove", () => {
  it("reorders scenes inside a chapter", () => {
    const plan = planMove(tree, "b", "a");
    expect(plan).toEqual({ parentId: "c1", orderedIds: ["b", "a"] });
  });

  it("moves a scene onto another chapter", () => {
    const plan = planMove(tree, "a", "c2");
    expect(plan).toEqual({ parentId: "c2", orderedIds: ["c", "a"] });
  });

  it("moves a chapter onto another book", () => {
    const plan = planMove(tree, "c1", "b2");
    expect(plan?.parentId).toBe("b2");
    expect(plan?.orderedIds).toEqual(["c2", "c1"]);
  });

  it("rejects a scene dropped on a book", () => {
    expect(planMove(tree, "a", "b1")).toBeNull();
  });
});

describe("applyMove", () => {
  it("updates parent and compacts the old sibling order", () => {
    const plan = planMove(tree, "a", "c");
    expect(plan).not.toBeNull();
    const next = applyMove(tree, "a", plan!);
    const moved = next.find((node) => node.id === "a");
    const beta = next.find((node) => node.id === "b");
    expect(moved?.parentId).toBe("c2");
    expect(beta?.order).toBe(0);
    expect(moved?.order).toBe(0);
    expect(next.find((node) => node.id === "c")?.order).toBe(1);
  });
});
