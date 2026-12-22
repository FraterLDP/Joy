import { grammarIssues, type GrammarIssue, type RawLint } from "@/data/grammar";

const MAX_CACHED = 4000;
const MAX_FAILURES = 3;

const cache = new Map<string, GrammarIssue[]>();
const listeners = new Set<() => void>();
let worker: Worker | null = null;
let busy: string | null = null;
let queue: string[] = [];
let failures = 0;
let notifyTimer = 0;

/** What was found in this paragraph, or undefined while it has not been read yet. */
export function grammarFor(text: string): GrammarIssue[] | undefined {
  return cache.get(text);
}

/** Replaces the waiting list, so text that has since been retyped is never read. */
export function wantGrammar(texts: string[]): void {
  queue = texts.filter((text) => text !== busy && !cache.has(text));
  pump();
}

export function onGrammar(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) queue = [];
  };
}

function store(text: string, lints: RawLint[]) {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(text, grammarIssues(text, lints));
  // A long scene arrives a paragraph at a time. Redraw now and then, and once at the end.
  if (queue.length === 0) {
    window.clearTimeout(notifyTimer);
    notifyTimer = 0;
    for (const listener of listeners) listener();
  } else if (!notifyTimer) {
    notifyTimer = window.setTimeout(() => {
      notifyTimer = 0;
      for (const listener of listeners) listener();
    }, 400);
  }
}

/** Joy's own rules still apply to a paragraph the engine could not read. */
function failed(text: string | null) {
  failures += 1;
  worker?.terminate();
  worker = null;
  busy = null;
  if (text !== null) store(text, []);
  pump();
}

function pump() {
  if (busy !== null) return;
  const text = queue.shift();
  if (text === undefined) return;
  if (failures >= MAX_FAILURES || typeof Worker === "undefined") {
    store(text, []);
    pump();
    return;
  }
  if (!worker) {
    worker = new Worker(new URL("./grammar.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (
      event: MessageEvent<{ text: string; lints?: RawLint[]; error?: string }>,
    ) => {
      if (!event.data.lints) {
        console.warn("The grammar check stopped.", event.data.error);
        failed(event.data.text);
        return;
      }
      busy = null;
      store(event.data.text, event.data.lints);
      pump();
    };
    worker.onerror = (event) => {
      console.warn("The grammar check stopped.", event.message);
      failed(busy);
    };
  }
  busy = text;
  worker.postMessage(text);
}
