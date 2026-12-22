import {
  Background,
  Controls,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef } from "react";
import { positionsDuringDrag } from "@/data/graphDrag";
import type { StoryGraph } from "@/data/worldTypes";
import { EmptyPane, Name } from "./EmptyPane";
import { useWorld } from "@/state/world";

export function GraphPane() {
  const graphs = useWorld((state) => state.bundle.graphs);
  const entries = useWorld((state) => state.bundle.entries);
  const graphId = useWorld((state) => state.graphId);
  const saveGraph = useWorld((state) => state.saveGraph);
  const removeGraph = useWorld((state) => state.removeGraph);
  const graph = graphs.find((item) => item.id === graphId) ?? null;
  const entryChoices = useMemo(
    () => entries.map((entry) => ({ id: entry.id, title: entry.title })),
    [entries],
  );

  async function create(kind: "family" | "faction") {
    await saveGraph({
      id: crypto.randomUUID(),
      title: kind === "family" ? "Family" : "Factions",
      kind,
      nodes: [],
      edges: [],
    });
  }

  return (
    <div className="world-split">
      <aside className="world-list">
        <div className="actions">
          <button className="primary" type="button" onClick={() => void create("family")}>
            Family tree
          </button>
          <button className="ghost" type="button" onClick={() => void create("faction")}>
            Faction web
          </button>
        </div>
        <ul className="recent">
          {graphs.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => useWorld.setState({ graphId: item.id })}>
                {item.title}
                <span className="quiet"> · {item.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {graph ? (
        <GraphCanvas
          graph={graph}
          entries={entryChoices}
          onSave={saveGraph}
          onDelete={() => void removeGraph(graph.id)}
        />
      ) : (
        <EmptyPane
          title="See who is tied to whom"
          text="Place people or groups from World and draw a line between two of them. A family tree is for kin. A faction web is for alliances and grudges."
          action="Draw a family tree"
          onAction={() => void create("family")}
        >
          <line x1="70" y1="45" x2="200" y2="105" />
          <line x1="330" y1="45" x2="200" y2="105" />
          <Name x={70} y={45} text="Maeve" />
          <Name x={330} y={45} text="Lugh" />
          <Name x={200} y={105} text="Ruth" />
        </EmptyPane>
      )}
    </div>
  );
}

function GraphCanvas({
  graph,
  entries,
  onSave,
  onDelete,
}: {
  graph: StoryGraph;
  entries: { id: string; title: string }[];
  onSave: (graph: StoryGraph) => Promise<void>;
  onDelete: () => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const dragging = useRef(new Set<string>());
  useEffect(() => {
    setNodes((current) => {
      const placed = positionsDuringDrag(
        graph.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y })),
        current.map((node) => ({ id: node.id, x: node.position.x, y: node.position.y })),
        dragging.current,
      );
      const byId = new Map(placed.map((node) => [node.id, node]));
      return graph.nodes.map((node) => {
        const position = byId.get(node.id) ?? node;
        return {
          id: node.id,
          position: { x: position.x, y: position.y },
          data: {
            label: entries.find((entry) => entry.id === node.entryId)?.title ?? "Missing entry",
          },
        };
      });
    });
    setEdges(
      graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
      })),
    );
  }, [graph.id, graph.nodes, graph.edges, entries, setEdges, setNodes]);
  const onConnect = (connection: Connection) => {
    const next = addEdge(
      { ...connection, id: crypto.randomUUID(), label: graph.kind === "family" ? "kin" : "tie" },
      edges,
    );
    void onSave({
      ...graph,
      edges: next.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: typeof edge.label === "string" ? edge.label : "",
      })),
    });
  };

  return (
    <div className="world-main">
      <header className="page-head">
        <h2>{graph.title}</h2>
        <button className="texty" type="button" onClick={onDelete}>
          Delete
        </button>
      </header>
      <label className="field">
        <span>Add an entry</span>
        <select
          defaultValue=""
          onChange={(event) => {
            const entryId = event.target.value;
            if (!entryId) return;
            void onSave({
              ...graph,
              nodes: [
                ...graph.nodes,
                { id: crypto.randomUUID(), entryId, x: 40 + graph.nodes.length * 30, y: 40 },
              ],
            });
            event.target.value = "";
          }}
        >
          <option value="">Choose</option>
          {entries.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      </label>
      <div className="graph-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStart={(_event, node) => {
            dragging.current.add(node.id);
          }}
          onSelectionDragStart={(_event, dragged) => {
            for (const node of dragged) dragging.current.add(node.id);
          }}
          onNodeDragStop={(_event, node) => {
            dragging.current.delete(node.id);
            void onSave({
              ...graph,
              nodes: graph.nodes.map((item) =>
                item.id === node.id ? { ...item, x: node.position.x, y: node.position.y } : item,
              ),
            });
          }}
          onSelectionDragStop={(_event, dragged) => {
            const moved = new Map(dragged.map((node) => [node.id, node.position]));
            for (const node of dragged) dragging.current.delete(node.id);
            void onSave({
              ...graph,
              nodes: graph.nodes.map((item) => {
                const position = moved.get(item.id);
                return position ? { ...item, x: position.x, y: position.y } : item;
              }),
            });
          }}
          onConnect={onConnect}
          fitView
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>
    </div>
  );
}
