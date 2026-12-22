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
