import { readingOrder, type ManuscriptNode } from "./continuity";

export interface BesideNode extends ManuscriptNode {
  kind: string;
  title: string;
}

export interface BesideDoc {
  key: string;
  id: string;
  kind: "scene" | "entry";
  title: string;
  body: string;
}

/** Scenes in reading order, then wiki pages, leaving out the scene already on the left. */
export function besideDocuments(
  nodes: BesideNode[],
  scenes: { id: string; body: string }[],
  entries: { id: string; title: string; body: string }[],
  currentSceneId: string,
): BesideDoc[] {
  const bodies = new Map(scenes.map((scene) => [scene.id, scene.body]));
  const ranks = readingOrder(nodes);
  const sceneDocs = nodes
    .filter((node) => node.kind === "scene" && node.id !== currentSceneId)
    .sort((a, b) => (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0))
    .map((node) => ({
      key: `scene:${node.id}`,
      id: node.id,
      kind: "scene" as const,
      title: node.title,
      body: bodies.get(node.id) ?? "",
    }));
  const entryDocs = [...entries]
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((entry) => ({
      key: `entry:${entry.id}`,
      id: entry.id,
      kind: "entry" as const,
      title: entry.title,
      body: entry.body,
    }));
  return [...sceneDocs, ...entryDocs];
}
