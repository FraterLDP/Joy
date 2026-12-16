import { describe, expect, it } from "vitest";
import { graphWithLink } from "./suggestedLinks";

describe("graphWithLink", () => {
  it("creates an appears-with graph and does not add the same bond twice", () => {
    const first = graphWithLink([], "ada", "bo", {
      graphId: "g",
      leftNode: "n1",
      rightNode: "n2",
      edgeId: "e",
    });
    expect(first.title).toBe("Appears with");
    expect(first.edges).toHaveLength(1);
    const again = graphWithLink([first], "ada", "bo", {
      graphId: "g2",
      leftNode: "n3",
      rightNode: "n4",
      edgeId: "e2",
    });
    expect(again.edges).toHaveLength(1);
    expect(again.nodes).toHaveLength(2);
  });
});
