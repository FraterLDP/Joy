const BOUNDARY = /^::: joy-scene ([0-9a-fA-F-]{36})(?:[ \t]+(.*))?$/;

export interface ChapterPiece {
  id: string;
  title: string;
  body: string;
}

export type ChapterSplit = { ok: true; scenes: ChapterPiece[] } | { ok: false; reason: string };

/** One line the writer can see. The id is the scene. The rest of the line is its title. */
export function sceneBoundary(id: string, title: string): string {
  const clean = title.replace(/[\r\n]+/g, " ").trim();
  return clean ? `::: joy-scene ${id} ${clean}` : `::: joy-scene ${id}`;
}

/** Scenes in binder order, as one document. A boundary line starts each scene. */
export function joinChapter(scenes: ChapterPiece[]): string {
  return scenes
    .map((scene) => {
      const body = scene.body.replace(/\r\n?/g, "\n").replace(/\s+$/u, "");
      return `${sceneBoundary(scene.id, scene.title)}\n\n${body}`;
    })
    .join("\n\n");
}

/**
 * Puts the document back into scenes. Fails closed: a missing, extra, or
 * duplicate boundary returns no scenes, so a save can refuse to write.
 * Text typed before the first boundary stays on the first scene.
 */
export function splitChapter(draft: string, expectedIds: readonly string[]): ChapterSplit {
  const lines = draft.replace(/\r\n?/g, "\n").split("\n");
  const lead: string[] = [];
  const parts: { id: string; title: string; lines: string[] }[] = [];
  let current: { id: string; title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const match = BOUNDARY.exec(line.trim());
    if (match?.[1]) {
      if (current) parts.push(current);
      current = { id: match[1].toLowerCase(), title: (match[2] ?? "").trim(), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
    else lead.push(line);
  }
  if (current) parts.push(current);
  if (parts.length === 0) {
    return {
      ok: false,
      reason: "The scene boundaries are missing, so this was not saved.",
    };
  }
  const found = parts.map((part) => part.id);
  const expected = expectedIds.map((id) => id.toLowerCase());
  const same =
    found.length === expected.length &&
    expected.every((id) => found.filter((item) => item === id).length === 1);
  if (!same) {
    return {
      ok: false,
      reason:
        "A scene boundary was changed, so this was not saved. Put each scene line back, then save again.",
    };
  }
  const leadText = lead.join("\n").trim();
  const scenes = parts.map((part, index) => {
    let body = part.lines.join("\n").replace(/^\n/u, "").replace(/\s+$/u, "");
    if (index === 0 && leadText) body = body ? `${leadText}\n\n${body}` : leadText;
    const id = expectedIds.find((item) => item.toLowerCase() === part.id) ?? part.id;
    return { id, title: part.title, body };
  });
  return { ok: true, scenes };
}
