const STOP = new Set([
  "The",
  "A",
  "An",
  "I",
  "He",
  "She",
  "They",
  "It",
  "And",
  "But",
  "Or",
  "Of",
  "In",
  "On",
  "At",
  "To",
  "For",
  "With",
  "His",
  "Her",
  "Their",
  "This",
  "That",
]);

export interface KnownName {
  id: string;
  name: string;
  aliases: string[];
}

export interface Candidate {
  name: string;
  count: number;
  kind: "name" | "dialogue" | "alias";
  sample: string;
  existingId?: string;
}

export function extractCandidates(text: string, existing: KnownName[] = []): Candidate[] {
  const counts = new Map<string, Candidate>();
  const add = (name: string, kind: Candidate["kind"], sample: string) => {
    const key = name.toLowerCase();
    const current = counts.get(key);
    if (current) {
      current.count += 1;
      if (kind === "dialogue") current.kind = "dialogue";
      return;
    }
    counts.set(key, { name, count: 1, kind, sample });
  };
  for (const match of text.matchAll(/\b[A-Z][\p{L}'’]+(?:\s+[A-Z][\p{L}'’]+){0,2}\b/gu)) {
    const name = match[0];
    if (STOP.has(name) || name.length < 2) continue;
    const start = Math.max(0, (match.index ?? 0) - 20);
    add(name, "name", text.slice(start, start + name.length + 40).trim());
  }
  for (const match of text.matchAll(
    /\b([A-Z][\p{L}'’]+)\s+(?:said|asked|whispered|called|cried|muttered)\b/gu,
  )) {
    if (match[1]) add(match[1], "dialogue", match[0]);
  }
  const candidates = [...counts.values()].filter(
    (candidate) => candidate.count >= 2 || candidate.kind === "dialogue",
  );
  for (const candidate of candidates) {
    const known = existing.find((entry) =>
      [entry.name, ...entry.aliases].some(
        (name) => name.toLowerCase() === candidate.name.toLowerCase(),
      ),
    );
    if (known) {
      candidate.kind = "alias";
      candidate.existingId = known.id;
    }
  }
  return candidates.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
