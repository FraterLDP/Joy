const KEY = "joy-proofread-ignored";
const MAX = 2000;

let known: Set<string> | null = null;

function load(): Set<string> {
  if (known) return known;
  known = new Set();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(saved))
      for (const item of saved) if (typeof item === "string") known.add(item);
  } catch {
    // A list that cannot be read only means the marks come back.
  }
  return known;
}

/**
 * Names one finding by its kind and the words around it. Only this number is kept, never the
 * text. Rewriting the words around it brings the finding back.
 */
export function dismissKey(kind: string, text: string, from: number, to: number): string {
  const context = `${kind}|${text.slice(Math.max(0, from - 24), from)}|${text.slice(from, to)}|${text.slice(to, to + 24)}`;
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < context.length; i += 1) {
    const code = context.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

export function isDismissed(key: string): boolean {
  return load().has(key);
}

export function dismiss(key: string): void {
  const set = load();
  set.add(key);
  const list = [...set].slice(-MAX);
  known = new Set(list);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage is full or blocked. It stays ignored until Joy closes.
  }
}
