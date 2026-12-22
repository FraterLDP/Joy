import { withoutPictures } from "./pictures";

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  const matches = withoutPictures(text).match(WORD);
  return matches?.length ?? 0;
}

export function sessionDelta(
  baselines: Record<string, number>,
  counts: Record<string, number>,
): number {
  let total = 0;
  for (const [id, baseline] of Object.entries(baselines)) {
    const current = counts[id];
    if (current === undefined) continue;
    total += current - baseline;
  }
  return total;
}
