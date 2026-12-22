import { plainProse } from "./manuscriptText";

/** A sentence from the book, or a line from World, shown as one side of a contradiction. */
export interface Passage {
  /** Empty for a line from World. */
  sceneId: string;
  text: string;
  /** Exact words to select when the scene opens. */
  find: string;
}

/** The sentence around a stretch of a scene's text. Long ones are cut around the words. */
export function sentenceAt(body: string, start: number, end: number): { from: number; to: number } {
  const stop = /[.!?…]["'”’)*_]*(?=\s|$)|\n/gu;
  let from = 0;
  let to = body.length;
  for (const match of body.matchAll(stop)) {
    const after = match.index + match[0].length;
    if (after <= start) from = after;
    else if (match.index >= end - 1) {
      to = match[0] === "\n" ? match.index : after;
      break;
    }
  }
  return { from, to };
}

export function passageAt(sceneId: string, body: string, start: number, end: number): Passage {
  const { from, to } = sentenceAt(body, start, end);
  const left = Math.max(from, start - 140);
  const right = Math.min(to, end + 140);
  const text = plainProse(body.slice(left, right)).replace(/\s+/g, " ").trim();
  return {
    sceneId,
    text: `${left > from ? "… " : ""}${text}${right < to ? " …" : ""}`,
    find: body.slice(start, end),
  };
}
