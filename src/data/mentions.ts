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

const TOKEN = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

interface Needle {
  entryId: string;
  parts: string[];
}

export function findMentions(text: string, entries: MentionEntry[]): MentionHit[] {
  const lookup = new Map<string, Needle>();
  let max = 1;
  const ranked: Needle[] = [];
  for (const entry of entries) {
    for (const raw of [entry.name, ...entry.aliases]) {
      const parts = raw
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((part) => part.length > 0);
      if (parts.join("").length < 2) continue;
      ranked.push({ entryId: entry.id, parts });
      max = Math.max(max, parts.length);
    }
  }
  ranked.sort(
    (a, b) =>
      b.parts.length - a.parts.length || b.parts.join(" ").length - a.parts.join(" ").length,
  );
  for (const needle of ranked) {
    const key = needle.parts.join("\0");
    if (!lookup.has(key)) lookup.set(key, needle);
  }
  if (lookup.size === 0) return [];

  const tokens: { text: string; start: number; end: number }[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    tokens.push({ text: match[0].toLowerCase(), start, end: start + match[0].length });
  }

  const hits: MentionHit[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const room = Math.min(max, tokens.length - index);
    for (let length = room; length >= 1; length -= 1) {
      const key = tokens
        .slice(index, index + length)
        .map((token) => token.text)
        .join("\0");
      const needle = lookup.get(key);
      if (!needle) continue;
      const start = tokens[index]?.start ?? 0;
      const end = tokens[index + length - 1]?.end ?? start;
      const actual = text.slice(start, end).replace(/\s+/g, " ").toLowerCase();
      if (actual !== needle.parts.join(" ")) continue;
      hits.push({ entryId: needle.entryId, start, end, text: text.slice(start, end) });
      index += length - 1;
      break;
    }
  }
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
