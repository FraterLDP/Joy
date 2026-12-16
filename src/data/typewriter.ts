/** How far to scroll so the caret sits in the middle of the writing pane. */
export function typewriterDelta(caretTop: number, boxTop: number, height: number): number {
  if (height <= 0) return 0;
  return caretTop - boxTop - height / 2;
}
