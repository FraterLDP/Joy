import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useMemo, useRef } from "react";
import type { PlotBoard, PlotCard, Plotline } from "@/data/plot";
import { mapLayout, withPlaces, type Point } from "@/data/plotMap";
import { CardFace, colorVar } from "./PlotCardView";

interface CardData extends Record<string, unknown> {
  card: PlotCard;
  plotlines: Plotline[];
  selected: boolean;
  onOpen: (id: string) => void;
}
type CardNode = Node<CardData, "card">;
type LineNode = Node<{ line: Plotline }, "line">;
type MapNode = CardNode | LineNode;

/** Lines run between the middles of bubbles. The dot on the edge is where to pull a new one from. */
function Ends() {
  return (
    <>
      <Handle id="middle" type="source" position={Position.Top} className="map-middle" />
      <Handle id="pull" type="source" position={Position.Right} className="map-pull" />
    </>
  );
}

function CardBubble({ data }: NodeProps<CardNode>) {
  return (
    <>
      <button
        type="button"
        className="map-bubble"
        data-card={data.card.id}
        aria-pressed={data.selected}
        style={colorVar(data.card, data.plotlines)}
        onClick={() => data.onOpen(data.card.id)}
      >
        <CardFace card={data.card} plotlines={data.plotlines} />
      </button>
      <Ends />
    </>
  );
}

function LineBubble({ data }: NodeProps<LineNode>) {
  return (
    <>
      <div className="map-line-name" style={{ background: data.line.color }}>
        {data.line.name}
      </div>
      <Ends />
    </>
  );
}

const FIT = {
  padding: { x: "48px", top: "32px", bottom: "64px" } as const,
  maxZoom: 1,
};
const nodeTypes = { card: CardBubble, line: LineBubble };

interface MapProps {
  board: PlotBoard;
  cards: PlotCard[];
  shown: Set<string>;
  selected: string | null;
  onOpen: (id: string) => void;
  onSave: (board: PlotBoard) => void;
  /** A new card at a point, tied to the bubble it was pulled from. */
  onAdd: (board: PlotBoard, at: Point, from: string | null) => void;
  /** Joins two cards, or moves a card to the plot line it was joined to. */
  onJoin: (from: string, to: string) => void;
  onUnlink: (id: string) => void;
}

/** A free-form map. Bubbles are the same cards as in every other view. */
export function PlotMap(props: MapProps) {
  return (
    <ReactFlowProvider>
      <MapCanvas {...props} />
    </ReactFlowProvider>
  );
}

function MapCanvas({
  board,
  cards,
  shown,
  selected,
  onOpen,
  onSave,
  onAdd,
  onJoin,
  onUnlink,
}: MapProps) {
  const flow = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<MapNode>([]);
  const dragging = useRef(false);
  // Show the whole map once its bubbles have a size, and again after Tidy up.
  const ready = useNodesInitialized();
  const fitted = useRef(false);
  const arranged = board.plotlines.some((line) => line.x !== undefined);
  useEffect(() => {
    if (!ready || fitted.current) return;
    fitted.current = true;
    void flow.fitView(FIT);
  }, [ready, flow]);
  const wasArranged = useRef(arranged);
  useEffect(() => {
    if (wasArranged.current && !arranged) requestAnimationFrame(() => void flow.fitView(FIT));
    wasArranged.current = arranged;
  }, [arranged, flow]);
  const places = useMemo(() => mapLayout(board, cards), [board, cards]);

  useEffect(() => {
    if (dragging.current) return;
    setNodes((current) => {
      const measured = new Map(current.map((node) => [node.id, node.measured]));
      const base = (id: string) => ({
        id,
        position: places.get(id) ?? { x: 0, y: 0 },
        origin: [0.5, 0.5] as [number, number],
        measured: measured.get(id),
      });
      return [
        ...board.plotlines.map((line): MapNode => ({
          ...base(line.id),
          type: "line",
          data: { line },
        })),
        ...cards
          .filter((card) => shown.has(card.id))
          .map((card): MapNode => ({
            ...base(card.id),
            type: "card",
            data: { card, plotlines: board.plotlines, selected: selected === card.id, onOpen },
          })),
      ];
    });
  }, [board, cards, places, shown, selected, onOpen, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const ends = { sourceHandle: "middle", targetHandle: "middle" };
    return [
      ...cards
        .filter((card) => shown.has(card.id))
        .map((card) => ({
          id: `line-${card.id}`,
          source: card.plotlineId,
          target: card.id,
          ...ends,
          type: "straight",
          selectable: false,
          focusable: false,
          deletable: false,
          style: {
            stroke: board.plotlines.find((line) => line.id === card.plotlineId)?.color,
            strokeWidth: 1.5,
            opacity: 0.45,
          },
        })),
      ...(board.links ?? [])
        .filter((link) => shown.has(link.from) && shown.has(link.to))
        .map((link) => ({
          id: link.id,
          source: link.from,
          target: link.to,
          ...ends,
          type: "straight",
          label: link.label || undefined,
          className: "map-link",
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
        })),
    ];
  }, [board, cards, shown]);

  const addAt = (x: number, y: number, from: string | null) => {
    const at = flow.screenToFlowPosition({ x, y });
    onAdd(withPlaces(board, places), at, from);
  };

  return (
    <div
      className="plot-map"
      role="region"
      aria-label="Mind map"
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).classList.contains("react-flow__pane"))
          addAt(event.clientX, event.clientY, null);
      }}
    >
      <ReactFlow<MapNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStart={() => {
          dragging.current = true;
        }}
        onNodeDragStop={(_event, _node, moved) => {
          dragging.current = false;
          const next = new Map(places);
          for (const node of moved) next.set(node.id, node.position);
          onSave(withPlaces(board, next));
        }}
        onConnect={(connection) => onJoin(connection.source, connection.target)}
        onConnectEnd={(event, state) => {
          if (state.toNode || !state.fromNode) return;
          const point = "changedTouches" in event ? event.changedTouches[0]! : event;
          addAt(point.clientX, point.clientY, state.fromNode.id);
        }}
        onEdgesDelete={(gone) => gone.forEach((edge) => onUnlink(edge.id))}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={70}
        nodesFocusable={false}
        elementsSelectable
        deleteKeyCode={["Backspace", "Delete"]}
        onBeforeDelete={async ({ edges: gone }) => ({ nodes: [], edges: gone })}
        zoomOnDoubleClick={false}
        minZoom={0.15}
        maxZoom={1.6}
        fitViewOptions={FIT}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <p className="map-hint quiet">
        Double-click to add a card. Drag a card to move it. Pull the dot on its edge to connect it.
      </p>
    </div>
  );
}
