// A transition that unmounts the editor must wait for its pending autosave.
let pending: (() => Promise<void>) | undefined;
export function registerFlush(save: () => Promise<void>) {
  pending = save;
  return () => {
    if (pending === save) pending = undefined;
  };
}
export async function flushWriting() {
  await pending?.();
}
