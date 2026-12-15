import { readingOrder, type ManuscriptNode } from "./continuity";
import { findMentions } from "./mentions";

export interface ArcProgression {
  fieldKey: string;
  value: string;
}

export interface ArcStop {
  sceneId: string;
  sceneTitle: string;
  chapterTitle: string;
  bookTitle: string;
  order: number;
  progressions: ArcProgression[];
}

export interface CharacterArc {
  entryId: string;
  name: string;
  stops: ArcStop[];
}

export interface ArcNode extends ManuscriptNode {
  kind: string;
  title: string;
}

export interface ArcScene {
  id: string;
  body: string;
}

export interface ArcEntry {
  id: string;
  title: string;
  aliases: string[];
  entryType: string;
  progressions: { fieldKey: string; value: string; sceneId: string }[];
}

/**
 * Every scene a character appears in, in book reading order.
 * A scene counts when the name or an alias is in the text, or when a progression
 * is pinned to that scene.
 */
export function characterArcs(
  nodes: ArcNode[],
  scenes: ArcScene[],
  entries: ArcEntry[],
): CharacterArc[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ranks = readingOrder(nodes);
  const bodies = new Map(scenes.map((scene) => [scene.id, scene.body]));
  const sceneNodes = nodes
    .filter((node) => node.kind === "scene")
    .sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0));

  const titleOf = (id: string | null): string => (id ? (byId.get(id)?.title ?? "") : "");

  const arcs: CharacterArc[] = [];
  for (const entry of entries) {
    if (entry.entryType !== "character") continue;
    const needle = [{ id: entry.id, name: entry.title, aliases: entry.aliases }];
    const byScene = new Map<string, ArcProgression[]>();
    for (const step of entry.progressions) {
      if (!step.sceneId || !byId.has(step.sceneId)) continue;
      const list = byScene.get(step.sceneId) ?? [];
      list.push({ fieldKey: step.fieldKey, value: step.value });
      byScene.set(step.sceneId, list);
    }
    const stops: ArcStop[] = [];
    for (const scene of sceneNodes) {
      const body = bodies.get(scene.id) ?? "";
      const mentioned = findMentions(`${scene.title}\n${body}`, needle).some(
        (hit) => hit.entryId === entry.id,
      );
      const progressions = byScene.get(scene.id) ?? [];
      if (!mentioned && progressions.length === 0) continue;
      const chapter = scene.parentId ? byId.get(scene.parentId) : undefined;
      const book = chapter?.parentId ? byId.get(chapter.parentId) : undefined;
      stops.push({
        sceneId: scene.id,
        sceneTitle: scene.title,
        chapterTitle: titleOf(scene.parentId),
        bookTitle: book?.title ?? titleOf(chapter?.parentId ?? null),
        order: ranks.get(scene.id) ?? 0,
        progressions,
      });
    }
    arcs.push({ entryId: entry.id, name: entry.title, stops });
  }
  return arcs.sort((a, b) => a.name.localeCompare(b.name) || a.entryId.localeCompare(b.entryId));
}
