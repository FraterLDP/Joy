import type { StoryGraph } from "./worldTypes";

/** Add an approved "appears with" link to the bonds graph. Creates that graph when it is missing. */
export function graphWithLink(
  graphs: StoryGraph[],
  leftEntryId: string,
  rightEntryId: string,
  ids: { graphId: string; leftNode: string; rightNode: string; edgeId: string },
): StoryGraph {
  const current = graphs.find((graph) => graph.title === "Appears with");
  const graph: StoryGraph = current
    ? {
        ...current,
        nodes: current.nodes.map((node) => ({ ...node })),
        edges: current.edges.map((edge) => ({ ...edge })),
      }
    : {
        id: ids.graphId,
        title: "Appears with",
        kind: "faction",
        nodes: [],
        edges: [],
      };
  const ensure = (entryId: string, id: string, x: number) => {
    if (graph.nodes.some((node) => node.entryId === entryId)) return;
    graph.nodes.push({ id, entryId, x, y: 48 });
  };
  ensure(leftEntryId, ids.leftNode, 48);
  ensure(rightEntryId, ids.rightNode, 240);
  const left = graph.nodes.find((node) => node.entryId === leftEntryId);
  const right = graph.nodes.find((node) => node.entryId === rightEntryId);
  if (
    left &&
    right &&
    !graph.edges.some(
      (edge) =>
        (edge.source === left.id && edge.target === right.id) ||
        (edge.source === right.id && edge.target === left.id),
    )
  ) {
    graph.edges.push({ id: ids.edgeId, source: left.id, target: right.id, label: "appears with" });
  }
  return graph;
}
