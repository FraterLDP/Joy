import { describe, expect, it } from "vitest";
import { draftMapSvg, draftPins } from "./mapDraft";

describe("draftPins", () => {
  it("pulls linked places closer than unlinked ones and stays on the page", () => {
    const pins = draftPins(
      [
        { id: "a", name: "Ashford" },
        { id: "b", name: "Briar" },
        { id: "c", name: "Cairn" },
      ],
      [{ a: "a", b: "b" }],
    );
    expect(pins).toHaveLength(3);
    for (const pin of pins) {
      expect(pin.x).toBeGreaterThanOrEqual(0.1);
      expect(pin.x).toBeLessThanOrEqual(0.9);
      expect(pin.y).toBeGreaterThanOrEqual(0.1);
      expect(pin.y).toBeLessThanOrEqual(0.9);
    }
    const distance = (left: string, right: string) => {
      const a = pins.find((pin) => pin.id === left)!;
      const b = pins.find((pin) => pin.id === right)!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    expect(distance("a", "b")).toBeLessThan(distance("a", "c"));
    expect(draftMapSvg(pins)).toContain("Ashford");
  });
});
