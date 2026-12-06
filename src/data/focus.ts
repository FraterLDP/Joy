export type FocusMode = "drafting" | "editing" | "worldbuilding";
export type FocusEnd = "words" | "pages" | "timer" | "manual";

export interface FocusSession {
  mode: FocusMode;
  end: FocusEnd;
  target: number;
  startedWords: number;
  startedAt: number;
}

export function focusComplete(session: FocusSession, wordsNow: number, now: number): boolean {
  if (session.end === "manual") return false;
  const gained = Math.max(0, wordsNow - session.startedWords);
  if (session.end === "words") return gained >= session.target;
  if (session.end === "pages") return Math.floor(gained / 250) >= session.target;
  return now - session.startedAt >= session.target * 60_000;
}

export function lastLine(text: string): string {
  const lines = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines[lines.length - 1] ?? "";
}

export function repeatedNewNames(
  text: string,
  known: { id: string; name: string; aliases: string[] }[],
  minimum = 3,
): string[] {
  const counts = new Map<string, number>();
  for (const match of text.matchAll(/\b[A-Z][\p{L}'’]{2,}(?:\s+[A-Z][\p{L}'’]{2,})?\b/gu)) {
    const name = match[0];
    if (
      known.some((entry) =>
        [entry.name, ...entry.aliases].some((alias) => alias.toLowerCase() === name.toLowerCase()),
      )
    ) {
      continue;
    }
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, count]) => count >= minimum).map(([name]) => name);
}
