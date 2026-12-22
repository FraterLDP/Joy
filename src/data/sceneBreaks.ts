/**
 * A line that writers use to part two scenes: ***, * * *, #, ###, ⁂, ~~~ or • • •.
 * Dashes and underscores count only after a blank line, because Markdown also
 * uses a dashed line straight under some text to make it a heading.
 */
const MARKS =
  /^(?:(?:\\?\*[ \t]*){3,}|#|(?:#[ \t]*){3}|⁂|~|(?:~[ \t]*){3,}|(?:[•·][ \t]*){3,}|#+[ \t]*scene(?:[ \t]+\d+)?|scene[ \t]+\d+)$/iu;
const DASHES = /^(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|[–—](?:[ \t]*[–—]){2,})$/u;

export function isSceneBreak(line: string, previous = ""): boolean {
  const mark = line.trim();
  return MARKS.test(mark) || (DASHES.test(mark) && !previous.trim());
}

/** The scenes in a chapter's text, without the marks between them. Never empty. */
export function splitScenes(body: string): string[] {
  const lines = body.split(/\r?\n/);
  const parts: string[][] = [[]];
  lines.forEach((line, index) => {
    if (isSceneBreak(line, lines[index - 1])) parts.push([]);
    else parts[parts.length - 1]?.push(line);
  });
  const scenes = parts.map((part) => part.join("\n").trim()).filter(Boolean);
  return scenes.length ? scenes : [""];
}
