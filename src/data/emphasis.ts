/** A run of book prose with Markdown emphasis turned into a style. */
export interface EmphasisRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

/**
 * Reads `*italic*`, `**bold**`, and `***both***` (underscores too).
 * The marks are the ones the editor writes. A scene-break line is not passed here.
 */
export function emphasisRuns(input: string): EmphasisRun[] {
  const runs: EmphasisRun[] = [];
  let bold = false;
  let italic = false;
  let buf = "";
  const flush = () => {
    if (!buf) return;
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic) last.text += buf;
    else runs.push({ text: buf, bold, italic });
    buf = "";
  };
  for (let i = 0; i < input.length;) {
    const star = input[i] === "*" || input[i] === "_";
    const mark = star ? input[i] : "";
    if (mark && input.startsWith(mark + mark + mark, i)) {
      flush();
      bold = !bold;
      italic = !italic;
      i += 3;
      continue;
    }
    if (mark && input.startsWith(mark + mark, i)) {
      flush();
      bold = !bold;
      i += 2;
      continue;
    }
    if (mark) {
      flush();
      italic = !italic;
      i += 1;
      continue;
    }
    buf += input[i];
    i += 1;
  }
  flush();
  return runs;
}
