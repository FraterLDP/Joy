/**
 * Lets code outside the editor change the open scene on disk safely (an accepted
 * revision or margin note). `holdEditor` saves what was typed, then stops the editor
 * from saving again, so its save on closing can't write the old text back over the
 * change. `releaseEditor` lets it save again if it is still showing.
 */
interface EditorHandle {
  sceneId: string;
  /** When set, a hold for any of these scenes holds this editor. A chapter editor covers its scenes. */
  covers?: (sceneId: string) => boolean;
  flush: () => Promise<void>;
  hold: (held: boolean) => void;
}

function coversScene(handle: EditorHandle, sceneId: string): boolean {
  return handle.covers?.(sceneId) ?? handle.sceneId === sceneId;
}

let current: EditorHandle | null = null;

export function registerEditor(handle: EditorHandle): () => void {
  current = handle;
  return () => {
    if (current === handle) current = null;
  };
}

export async function holdEditor(sceneId: string): Promise<void> {
  if (!current || !coversScene(current, sceneId)) return;
  await current.flush();
  current.hold(true);
}

export function releaseEditor(sceneId: string): void {
  if (current && coversScene(current, sceneId)) current.hold(false);
}

/** Writes the open scene to disk now, for example before the desk is closed, so the last sentence is on disk. */
export async function flushEditor(): Promise<void> {
  await current?.flush();
}

const pendingSaves = new Set<() => Promise<unknown>>();

/** Lists a change that is typed but not saved yet, so closing the window can save it. */
export function registerPending(save: () => Promise<unknown>): () => void {
  pendingSaves.add(save);
  return () => {
    pendingSaves.delete(save);
  };
}

export async function flushPending(): Promise<void> {
  const saves = [...pendingSaves];
  pendingSaves.clear();
  await Promise.all(saves.map((save) => save()));
}

interface SceneSplit {
  sceneId: string;
  head: string;
  tail: string;
}

let splitReader: (() => SceneSplit | null) | null = null;

export function registerSplitReader(reader: () => SceneSplit | null): () => void {
  splitReader = reader;
  return () => {
    if (splitReader === reader) splitReader = null;
  };
}

export function readSceneSplit(): SceneSplit | null {
  return splitReader?.() ?? null;
}
