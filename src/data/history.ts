export interface BookGoal {
  target: number;
  deadline: string;
}

export interface WritingHistory {
  books: Record<string, BookGoal>;
  days: Record<string, number>;
}

export function emptyHistory(): WritingHistory {
  return { books: {}, days: {} };
}

export function todayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value);
}

export function normalizeHistory(
  input: Partial<WritingHistory> | null | undefined,
): WritingHistory {
  const books: Record<string, BookGoal> = {};
  for (const [id, goal] of Object.entries(input?.books ?? {})) {
    if (!id.trim() || !goal) continue;
    const deadline = goal.deadline?.trim() ?? "";
    books[id] = {
      target: Math.min(5_000_000, Math.max(0, Math.round(Number(goal.target) || 0))),
      deadline: isDay(deadline) ? deadline : "",
    };
  }
  const days: Record<string, number> = {};
  for (const [day, words] of Object.entries(input?.days ?? {})) {
    const count = Math.round(Number(words) || 0);
    if (isDay(day) && count !== 0) days[day] = count;
  }
  return { books, days };
}

/** Adds the change in a scene's word count to that day's plain total. */
export function recordWords(history: WritingHistory, day: string, delta: number): WritingHistory {
  if (!isDay(day) || !delta) return history;
  const total = (history.days[day] ?? 0) + delta;
  const days = { ...history.days };
  if (total === 0) delete days[day];
  else days[day] = total;
  return { ...history, days };
}

export function bookWordCount(
  nodes: { id: string; kind: string; parentId: string | null; wordCount: number }[],
  bookId: string,
  live?: { id: string; words: number },
): number {
  const chapters = new Set(
    nodes
      .filter((node) => node.kind === "chapter" && node.parentId === bookId)
      .map((node) => node.id),
  );
  return nodes
    .filter((node) => node.kind === "scene" && node.parentId && chapters.has(node.parentId))
    .reduce((sum, node) => sum + (live && node.id === live.id ? live.words : node.wordCount), 0);
}
