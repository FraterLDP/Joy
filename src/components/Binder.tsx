import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMemo, useState } from "react";
import { childrenOf, planMove } from "@/data/tree";
import type { NodeMeta } from "@/data/types";
import { useProject } from "@/state/project";

const childKind: Record<string, string | undefined> = {
  series: "book",
  book: "chapter",
  chapter: "scene",
};

const childLabel: Record<string, string> = {
  series: "book",
  book: "chapter",
  chapter: "scene",
};

export function Binder() {
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const hits = useProject((state) => state.hits);
  const selectScene = useProject((state) => state.selectScene);
  const createNode = useProject((state) => state.createNode);
  const renameNode = useProject((state) => state.renameNode);
  const moveNode = useProject((state) => state.moveNode);
  const deleteNode = useProject((state) => state.deleteNode);
  const search = useProject((state) => state.search);
  const clearSearch = useProject((state) => state.clearSearch);
  const exportBook = useProject((state) => state.exportBook);
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const open = useMemo(() => {
    const ids = new Set(
      nodes.filter((node) => node.kind !== "scene" && !closed.has(node.id)).map((node) => node.id),
    );
    return ids;
  }, [nodes, closed]);

  const rows = useMemo(() => flatten(nodes, open), [nodes, open]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd(event: DragEndEvent) {
    const overId = event.over ? String(event.over.id) : null;
    if (!overId) return;
    const plan = planMove(nodes, String(event.active.id), overId);
    if (!plan) return;
    void moveNode(String(event.active.id), plan.parentId, plan.orderedIds);
  }

  return (
    <aside className="binder">
      <div className="binder-head">
        <p className="kind">Binder</p>
        <button
          className="texty"
          type="button"
          onClick={() => void createNode(null, "series", "New series")}
        >
          Add series
        </button>
      </div>
      <label className="search">
        <span className="quiet">Search</span>
        <input
          value={query}
          placeholder="Search the project"
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            if (value.trim()) void search(value);
            else clearSearch();
          }}
        />
      </label>
      {query.trim() ? (
        <ul className="recent">
          {hits.length === 0 ? <li className="quiet">Nothing matched.</li> : null}
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => hit.kind === "scene" && void selectScene(hit.id)}
              >
                <strong>{hit.title}</strong>
                <div className="quiet">{hit.snippet}</div>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext
            items={rows.map((node) => node.id)}
            strategy={verticalListSortingStrategy}
          >
            {rows.map((node) => (
              <TreeRow
                key={node.id}
                node={node}
                depth={depth(nodes, node)}
                active={node.id === activeId}
                open={open.has(node.id)}
                confirming={confirmId === node.id}
                onOpen={() =>
                  setClosed((current) => {
                    const next = new Set(current);
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  })
                }
                onSelect={() => {
                  if (node.kind === "scene") void selectScene(node.id);
                  else
                    setClosed((current) => {
                      const next = new Set(current);
                      next.delete(node.id);
                      return next;
                    });
                }}
                onRename={(title) => void renameNode(node.id, title)}
                onAdd={() => {
                  const kind = childKind[node.kind];
                  if (!kind) return;
                  const count =
                    nodes.filter((item) => item.kind === kind && item.parentId === node.id).length +
                    1;
                  const title =
                    kind === "chapter"
                      ? `Chapter ${count}`
                      : kind === "scene"
                        ? `Scene ${count}`
                        : `Book ${count}`;
                  void createNode(node.id, kind, title);
                }}
                onExport={(format, options) => void exportBook(node.id, format, options)}
                onAskDelete={() => setConfirmId(node.id)}
                onDelete={() => {
                  setConfirmId(null);
                  void deleteNode(node.id);
                }}
              />
            ))}
          </SortableContext>
        </DndContext>
      )}
    </aside>
  );
}

function TreeRow({
  node,
  depth,
  active,
  open,
  confirming,
  onOpen,
  onSelect,
  onRename,
  onAdd,
  onExport,
  onAskDelete,
  onDelete,
}: {
  node: NodeMeta;
  depth: number;
  active: boolean;
  open: boolean;
  confirming: boolean;
  onOpen: () => void;
  onSelect: () => void;
  onRename: (title: string) => void;
  onAdd: () => void;
  onExport: (
    format: "md" | "docx" | "epub" | "pdf",
    options: {
      penName: string;
      sceneBreaks: boolean;
      chapterHeadings: boolean;
      frontMatter: boolean;
    },
  ) => void;
  onAskDelete: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition } =
    useSortable({
      id: node.id,
    });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(node.title);
  const [penName, setPenName] = useState("");
  const [sceneBreaks, setSceneBreaks] = useState(true);
  const [chapterHeadings, setChapterHeadings] = useState(true);
  const [frontMatter, setFrontMatter] = useState(true);
  const canAdd = childKind[node.kind] !== undefined;
  return (
    <div
      ref={setNodeRef}
      className={active ? "tree-row active" : "tree-row"}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        marginLeft: `${depth * 0.75}rem`,
      }}
    >
      {node.kind === "scene" ? (
        <span className="quiet" aria-hidden="true">
          ·
        </span>
      ) : (
        <button
          className="texty"
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={onOpen}
        >
          {open ? "▾" : "▸"}
        </button>
      )}
      {editing ? (
        <input
          value={title}
          aria-label="Rename"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            setEditing(false);
            if (title.trim() && title !== node.title) onRename(title);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") (event.target as HTMLInputElement).blur();
          }}
        />
      ) : (
        <button
          className="label"
          type="button"
          onClick={onSelect}
          onDoubleClick={() => setEditing(true)}
        >
          {node.title}
        </button>
      )}
      <button
        className="grip"
        type="button"
        aria-label={`Reorder ${node.title}`}
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
      >
        ⋮⋮
      </button>
      <details className="export">
        <summary aria-label={`Actions for ${node.title}`}>···</summary>
        <div>
          {canAdd ? (
            <button type="button" onClick={(event) => closeMenu(event, onAdd)}>
              Add {childLabel[node.kind]}
            </button>
          ) : null}
          {node.kind === "book" ? (
            <>
              <label className="field">
                Pen name
                <input
                  aria-label="Pen name"
                  value={penName}
                  onChange={(event) => setPenName(event.target.value)}
                />
              </label>
              <label className="quiet">
                <input
                  type="checkbox"
                  checked={sceneBreaks}
                  onChange={(event) => setSceneBreaks(event.target.checked)}
                />{" "}
                Scene breaks
              </label>
              <label className="quiet">
                <input
                  type="checkbox"
                  checked={chapterHeadings}
                  onChange={(event) => setChapterHeadings(event.target.checked)}
                />{" "}
                Chapter headings
              </label>
              <label className="quiet">
                <input
                  type="checkbox"
                  checked={frontMatter}
                  onChange={(event) => setFrontMatter(event.target.checked)}
                />{" "}
                Title page
              </label>
              {(["md", "docx", "epub", "pdf"] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  onClick={(event) =>
                    closeMenu(event, () =>
                      onExport(format, { penName, sceneBreaks, chapterHeadings, frontMatter }),
                    )
                  }
                >
                  Export {format === "md" ? "Markdown" : format.toUpperCase()}
                </button>
              ))}
            </>
          ) : null}
          <button
            type="button"
            onClick={(event) => closeMenu(event, confirming ? onDelete : onAskDelete)}
          >
            {confirming ? "Confirm delete" : "Delete"}
          </button>
        </div>
      </details>
    </div>
  );
}

function closeMenu(event: { currentTarget: EventTarget | null }, action: () => void) {
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.closest("details")?.removeAttribute("open");
  }
  action();
}

function flatten(nodes: NodeMeta[], open: Set<string>): NodeMeta[] {
  const rows: NodeMeta[] = [];
  const walk = (parentId: string | null) => {
    for (const node of childrenOf(nodes, parentId)) {
      rows.push(node);
      if (node.kind !== "scene" && open.has(node.id)) walk(node.id);
    }
  };
  walk(null);
  return rows;
}

function depth(nodes: NodeMeta[], node: NodeMeta): number {
  let level = 0;
  let parent = node.parentId;
  while (parent) {
    level += 1;
    parent = nodes.find((item) => item.id === parent)?.parentId ?? null;
  }
  return level;
}
