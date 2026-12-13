import { describe, expect, it } from "vitest";
import { positionsDuringDrag } from "./graphDrag";

describe("positionsDuringDrag", () => {
  it("keeps the dragged node where the pointer left it when the saved graph redraws", () => {
    const saved = [
      { id: "ada", x: 10, y: 10 },
      { id: "bo", x: 40, y: 40 },
    ];
    const live = [
      { id: "ada", x: 80, y: 120 },
      { id: "bo", x: 40, y: 40 },
    ];
    expect(positionsDuringDrag(saved, live, new Set(["ada"]))).toEqual([
      { id: "ada", x: 80, y: 120 },
      { id: "bo", x: 40, y: 40 },
    ]);
  });

  it("uses the saved place once the drag has ended", () => {
    const saved = [{ id: "ada", x: 80, y: 120 }];
    const live = [{ id: "ada", x: 10, y: 10 }];
    expect(positionsDuringDrag(saved, live, new Set())).toEqual([{ id: "ada", x: 80, y: 120 }]);
  });
});
