export interface CalendarMonth {
  name: string;
  days: number;
}

export interface StoryDate {
  year: number;
  month: number;
  day: number;
}

export function starterMonths(): CalendarMonth[] {
  return [
    "Dawn",
    "Thaw",
    "Seed",
    "Bloom",
    "High Sun",
    "Gold",
    "Ember",
    "Fade",
    "Frost",
    "Deep",
    "Still",
    "Turn",
  ].map((name) => ({ name, days: 30 }));
}

export function daysInYear(months: CalendarMonth[]): number {
  return months.reduce((sum, month) => sum + Math.max(0, month.days), 0);
}

export function dayNumber(date: StoryDate, months: CalendarMonth[]): number | null {
  if (!Number.isInteger(date.year) || date.month < 1 || date.month > months.length) return null;
  const month = months[date.month - 1];
  if (!month || date.day < 1 || date.day > month.days) return null;
  let prior = 0;
  for (let index = 0; index < date.month - 1; index += 1) prior += months[index]?.days ?? 0;
  return date.year * daysInYear(months) + prior + date.day;
}

export function formatStoryDate(date: StoryDate, months: CalendarMonth[]): string {
  const name = months[date.month - 1]?.name ?? "Month";
  return `${date.day} ${name} ${date.year}`;
}

export function compareDates(a: StoryDate, b: StoryDate, months: CalendarMonth[]): number {
  return (dayNumber(a, months) ?? 0) - (dayNumber(b, months) ?? 0);
}
