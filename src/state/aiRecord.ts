import { create } from "zustand";
import { readRecord, type RecordEvent, type RecordRow } from "@/data/aiRecord";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

interface RecordState {
  path: string | null;
  rows: RecordRow[];
  unreadable: number;
}

export const useRecord = create<RecordState>(() => ({ path: null, rows: [], unreadable: 0 }));

/** One write at a time, so two events in the same moment both stay. */
let queue: Promise<unknown> = Promise.resolve();

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

async function write(path: string, event: RecordEvent) {
  const row = { id: crypto.randomUUID(), at: new Date().toISOString(), ...event };
  await (await projectApi()).addToRecord(path, JSON.stringify(row));
  if (useRecord.getState().path === path)
    useRecord.setState((state) => ({ rows: [...state.rows, row as RecordRow] }));
}

/** Adds one line. A line that cannot be kept is said aloud, because a gap would mislead. */
export function record(path: string, event: RecordEvent): Promise<void> {
  return inTurn(() => write(path, event)).catch((error: unknown) => {
    useProject.setState({
      error: `Joy could not add to this project's record. ${errorMessage(error)}`,
    });
  });
}

/** For the open project, wherever the caller is. */
export function recordHere(event: RecordEvent) {
  const path = useProject.getState().opened?.path;
  if (path) void record(path, event);
}

/** Reads the record of a project, and begins one where there is none. */
export function openRecord(path: string): Promise<void> {
  return inTurn(async () => {
    const api = await projectApi();
    const found = readRecord(await api.readRecord(path));
    useRecord.setState({ path, ...found });
    if (found.rows.some((row) => row.kind === "started")) return;
    const ai = useProject.getState().opened?.manifest.ai;
    const suggestions = await api.loadSuggestions(path).catch(() => ({ items: [] }));
    const accepted = suggestions.items.some((item) => item.status === "accepted");
    const on = Boolean(ai && ai.privacy !== "off" && !ai.sanctuary);
    await write(path, { kind: "started", ...(accepted || on ? { before: true } : {}) });
  }).catch(() => undefined);
}
