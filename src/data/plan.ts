import type { BookGoal } from "./history";

export interface DailyPlan {
  /** Words to write today to finish on time. 0 on a day off. */
  today: number;
  /** Words written today so far. */
  written: number;
  /** Words still to go, before today's. */
  left: number;
  /** Days left to write on, today included when it is not a day off. */
  days: number;
  dayOff: boolean;
  state: "going" | "done" | "past";
  /** The day this pace would finish the book, when there is a pace to go by. */
  finish: string | null;
}

const DAY = 86_400_000;

/** Days are plain dates. Noon keeps daylight saving from moving one. */
function at(day: string): number {
  return Date.parse(`${day}T12:00:00Z`);
}

export function addDays(day: string, count: number): string {
  return new Date(at(day) + count * DAY).toISOString().slice(0, 10);
}

/** 0 is Sunday. */
export function weekday(day: string): number {
  return new Date(at(day)).getUTCDay();
}

/**
 * What to write today. The words left are shared over the days left, so a missed day is spread
 * thin over the rest and a good day makes every later one lighter.
 */
export function dailyPlan(
  goal: BookGoal | undefined,
  total: number,
  days: Record<string, number>,
  today: string,
): DailyPlan | null {
  if (!goal?.target || !goal.deadline) return null;
  const written = days[today] ?? 0;
  const left = Math.max(0, goal.target - (total - written));
  const off = new Set(goal.off ?? []);
  const dayOff = off.has(weekday(today));
  const recent = Array.from({ length: 14 }, (_, index) => days[addDays(today, -index - 1)] ?? 0);
  const pace = recent.reduce((sum, words) => sum + words, 0) / recent.length;
  const togo = goal.target - total;
  const span = pace > 0 ? Math.ceil(togo / pace) : 0;
  const finish = pace > 0 && togo > 0 && span < 3650 ? addDays(today, span) : null;
  const shape = { written, left, dayOff, finish };
  if (togo <= 0) return { ...shape, today: 0, days: 0, state: "done" };
  if (today > goal.deadline) return { ...shape, today: 0, days: 0, state: "past" };
  let open = 0;
  const length = Math.min(3650, Math.round((at(goal.deadline) - at(today)) / DAY));
  for (let index = 0; index <= length; index += 1) {
    if (!off.has(weekday(addDays(today, index)))) open += 1;
  }
  return {
    ...shape,
    today: dayOff && open > 0 ? 0 : Math.ceil(left / Math.max(1, open)),
    days: open,
    state: "going",
  };
}

/** "yesterday", "3 days ago", or the date. */
export function daysAgo(day: string, today: string): string {
  const gap = Math.round((at(today) - at(day)) / DAY);
  if (gap <= 0) return "today";
  if (gap === 1) return "yesterday";
  if (gap < 14) return `${gap} days ago`;
  return `on ${shortDate(day)}`;
}

export function shortDate(day: string): string {
  return new Date(at(day)).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** What the ring counts: today's share of the book when there is a date to finish by. */
export function ringCount(plan: DailyPlan | null, words: number, goal: number) {
  return plan && plan.state === "going" && plan.today > 0
    ? { words: Math.max(0, plan.written), goal: plan.today, daily: true }
    : { words: Math.max(0, words), goal, daily: false };
}
