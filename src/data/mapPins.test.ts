import { describe, expect, it } from "vitest";
import { pinPlace } from "./mapPins";

const ids = { mapId: "map", layerId: "layer", pinId: "pin" };

describe("pinPlace", () => {
  it("pins a wiki place on a new map, then leaves the existing pin alone", () => {
    const first = pinPlace(null, { id: "glen", title: "Glenmora" }, ids);
    expect(first.title).toBe("Places");
    expect(first.pins).toEqual([expect.objectContaining({ entryId: "glen", label: "Glenmora" })]);
    const again = pinPlace(first, { id: "glen", title: "Glenmora" }, { ...ids, pinId: "other" });
    expect(again.pins).toHaveLength(1);
    const second = pinPlace(
      first,
      { id: "river", title: "Black River" },
      { ...ids, pinId: "pin-2" },
    );
    expect(second.pins).toHaveLength(2);
    expect(second.pins[1]?.x).not.toBe(second.pins[0]?.x);
  });
});
