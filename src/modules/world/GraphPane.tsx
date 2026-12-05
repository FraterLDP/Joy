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
import { useEffect, useMemo } from "react";
import type { StoryGraph } from "@/data/worldTypes";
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
        <p className="lede">A family tree or a faction web, drawn from entries you already keep.</p>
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
  useEffect(() => {
    setNodes(
      graph.nodes.map((node) => ({
        id: node.id,
        position: { x: node.x, y: node.y },
        data: {
          label: entries.find((entry) => entry.id === node.entryId)?.title ?? "Missing entry",
        },
      })),
    );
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
          onNodeDragStop={(_event, node) =>
            void onSave({
              ...graph,
              nodes: graph.nodes.map((item) =>
                item.id === node.id ? { ...item, x: node.position.x, y: node.position.y } : item,
              ),
            })
          }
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
