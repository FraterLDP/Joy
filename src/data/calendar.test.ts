import { describe, expect, it } from "vitest";
import { compareDates, dayNumber, formatStoryDate, starterMonths } from "./calendar";

const months = starterMonths();

describe("calendar", () => {
  it("counts days across months and rejects a day the month does not have", () => {
    expect(dayNumber({ year: 2, month: 1, day: 1 }, months)).toBe(2 * 360 + 1);
    expect(dayNumber({ year: 0, month: 2, day: 1 }, months)).toBe(31);
    expect(dayNumber({ year: 0, month: 1, day: 31 }, months)).toBeNull();
    expect(formatStoryDate({ year: 412, month: 3, day: 3 }, months)).toBe("3 Seed 412");
  });

  it("sorts a later month after an earlier one", () => {
    const early = { year: 1, month: 1, day: 30 };
    const late = { year: 1, month: 4, day: 1 };
    expect(compareDates(early, late, months)).toBeLessThan(0);
  });
});
