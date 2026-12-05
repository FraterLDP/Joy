export interface MentionEntry {
  id: string;
  name: string;
  aliases: string[];
}

export interface MentionHit {
  entryId: string;
  start: number;
  end: number;
  text: string;
}

export function findMentions(text: string, entries: MentionEntry[]): MentionHit[] {
  const needles: { entryId: string; name: string }[] = [];
  for (const entry of entries) {
    for (const raw of [entry.name, ...entry.aliases]) {
      const name = raw.trim();
      if (name.length < 2) continue;
      needles.push({ entryId: entry.id, name });
    }
  }
  needles.sort((a, b) => b.name.length - a.name.length || a.name.localeCompare(b.name));
  const taken: Array<[number, number]> = [];
  const hits: MentionHit[] = [];
  for (const needle of needles) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(needle.name)}(?![\\p{L}\\p{N}])`,
      "giu",
    );
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      if (taken.some(([from, to]) => start < to && end > from)) continue;
      taken.push([start, end]);
      hits.push({ entryId: needle.entryId, start, end, text: match[0] });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  return hits;
}

export function mentionedIn(
  entryId: string,
  docs: { id: string; title: string; kind: string; body: string }[],
  entries: MentionEntry[],
): { id: string; title: string; kind: string }[] {
  return docs
    .filter(
      (doc) =>
        doc.id !== entryId &&
        findMentions(`${doc.title}\n${doc.body}`, entries).some((hit) => hit.entryId === entryId),
    )
    .map((doc) => ({ id: doc.id, title: doc.title, kind: doc.kind }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
