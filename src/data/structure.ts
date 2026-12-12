import type { MarginNote, NodeMeta } from "@/data/types";

export function mergeBodies(left: string, right: string): string {
  const head = left.replace(/\s+$/u, "");
  const tail = right.replace(/^\s+/u, "");
  if (!head) return tail;
  if (!tail) return head;
  return `${head}\n\n${tail}`;
}

/** Notes stay with the text that still contains their quote. */
export function assignNotes(
  notes: MarginNote[],
  head: string,
  tail: string,
): { head: MarginNote[]; tail: MarginNote[] } {
  const headNotes: MarginNote[] = [];
  const tailNotes: MarginNote[] = [];
  for (const note of notes) {
    const quote = note.quote.trim();
    if (quote && tail.includes(quote) && !head.includes(quote)) tailNotes.push(note);
    else headNotes.push(note);
  }
  return { head: headNotes, tail: tailNotes };
}

export function combineNotes(left: MarginNote[], right: MarginNote[]): MarginNote[] {
  const ids = new Set(left.map((note) => note.id));
  const extra = right.map((note) =>
    ids.has(note.id) ? { ...note, id: crypto.randomUUID() } : note,
  );
  return [...left, ...extra];
}

export function copyNotes(notes: MarginNote[]): MarginNote[] {
  return notes.map((note) => ({ ...note, id: crypto.randomUUID() }));
}

export function copyTitle(title: string): string {
  return title.endsWith(" copy") ? `${title} 2` : `${title} copy`;
}

export function nextSibling(nodes: NodeMeta[], id: string): NodeMeta | null {
  const node = nodes.find((item) => item.id === id);
  if (!node) return null;
  const siblings = nodes
    .filter((item) => item.kind === node.kind && item.parentId === node.parentId)
    .sort((a, b) => a.order - b.order);
  const index = siblings.findIndex((item) => item.id === id);
  return siblings[index + 1] ?? null;
}

export function orderAfter(nodes: NodeMeta[], afterId: string, newId: string): string[] | null {
  const node = nodes.find((item) => item.id === afterId);
  if (!node) return null;
  const ids = nodes
    .filter(
      (item) => item.kind === node.kind && item.parentId === node.parentId && item.id !== newId,
    )
    .sort((a, b) => a.order - b.order)
    .map((item) => item.id);
  const at = ids.indexOf(afterId);
  if (at < 0) return null;
  ids.splice(at + 1, 0, newId);
  return ids;
}
