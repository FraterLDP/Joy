import { describe, expect, it } from "vitest";
import { todayKey } from "./history";
import { dailyPlan, daysAgo } from "./plan";

// 2026-12-07 is a Monday.
const goal = { target: 10_000, deadline: "2026-12-11" };

describe("the daily plan", () => {
  it("shares what is left over the days left", () => {
    expect(dailyPlan(goal, 5_000, {}, "2026-12-07")).toMatchObject({
      today: 1_000,
      days: 5,
      left: 5_000,
      state: "going",
    });
  });

  it("spreads a missed day, and does not move while the writer writes", () => {
    expect(dailyPlan(goal, 5_000, {}, "2026-12-08")?.today).toBe(1_250);
    const during = dailyPlan(goal, 5_400, { "2026-12-08": 400 }, "2026-12-08");
    expect(during).toMatchObject({ today: 1_250, written: 400 });
  });

  it("leaves days off out, and asks nothing on one", () => {
    const rests = { ...goal, off: [3, 4] };
    expect(dailyPlan(rests, 4_000, {}, "2026-12-07")).toMatchObject({ days: 3, today: 2_000 });
    expect(dailyPlan(rests, 4_000, {}, "2026-12-09")).toMatchObject({ dayOff: true, today: 0 });
  });

  it("says when the book is done, when the date has passed, and when this pace ends", () => {
    expect(dailyPlan(goal, 10_000, {}, "2026-12-09")?.state).toBe("done");
    expect(dailyPlan(goal, 9_000, {}, "2026-12-12")?.state).toBe("past");
    expect(dailyPlan(goal, 9_000, { "2026-12-06": 7_000 }, "2026-12-07")?.finish).toBe(
      "2026-12-09",
    );
    expect(dailyPlan({ target: 10, deadline: "" }, 0, {}, "2026-12-07")).toBeNull();
  });

  it("goes by the writer's own calendar day", () => {
    expect(todayKey(new Date(2026, 11, 7, 23, 30))).toBe("2026-12-07");
    expect(todayKey(new Date(2026, 11, 7, 0, 30))).toBe("2026-12-07");
    expect(daysAgo("2026-12-06", "2026-12-07")).toBe("yesterday");
  });
});
