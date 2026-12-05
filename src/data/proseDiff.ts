import { diffWords } from "diff";

export interface DiffPiece {
  text: string;
  kind: "same" | "add" | "del";
}

export function proseDiff(
  before: string,
  after: string,
): { left: DiffPiece[]; right: DiffPiece[] } {
  const left: DiffPiece[] = [];
  const right: DiffPiece[] = [];
  for (const part of diffWords(before, after)) {
    if (part.added) right.push({ text: part.value, kind: "add" });
    else if (part.removed) left.push({ text: part.value, kind: "del" });
    else {
      left.push({ text: part.value, kind: "same" });
      right.push({ text: part.value, kind: "same" });
    }
  }
  return { left, right };
}
