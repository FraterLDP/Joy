import { useRef, useState } from "react";
import { childrenOf } from "@/data/tree";
import type { NodeMeta } from "@/data/types";
import { useProject } from "@/state/project";

export function Book({ write }: { write: () => void }) {
  const { opened, scene, createNode, renameNode, moveNode, deleteNode, selectScene } = useProject();
  const [menu, setMenu] = useState<NodeMeta | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  const timer = useRef(0);
  const held = useRef(false);
  if (!opened) return null;
  const nodes = opened.nodes;
  function show(node: NodeMeta) {
    setMenu(node);
    setName(node.title);
    setConfirm(false);
  }
  function rows(parent: string | null, depth: number): React.ReactNode {
    return childrenOf(nodes, parent).map((node) => (
      <div key={node.id}>
        <div
          className="book-row"
          style={{ paddingInlineStart: depth * 10 }}
          data-current={node.id === scene?.id}
        >
          <button
            onPointerDown={() => {
              held.current = false;
              timer.current = window.setTimeout(() => {
                held.current = true;
                show(node);
              }, 550);
            }}
            onPointerUp={() => clearTimeout(timer.current)}
            onPointerCancel={() => clearTimeout(timer.current)}
            onContextMenu={(e) => {
              e.preventDefault();
              show(node);
            }}
            onClick={async () => {
              if (held.current) return;
              if (node.kind === "scene") {
                await selectScene(node.id);
                write();
              } else show(node);
            }}
          >
            {node.title}
          </button>
          <button aria-label={`Options for ${node.title}`} onClick={() => show(node)}>
            ···
          </button>
        </div>
        {rows(node.id, depth + 1)}
      </div>
    ));
  }
  const peers = menu ? childrenOf(nodes, menu.parentId, menu.kind).map((n) => n.id) : [];
  const index = menu ? peers.indexOf(menu.id) : -1;
  function move(offset: number) {
    if (!menu) return;
    const reordered = [...peers];
    [reordered[index], reordered[index + offset]] = [peers[index + offset], peers[index]];
    void moveNode(menu.id, menu.parentId, reordered);
    setMenu(null);
  }
  return (
    <>
      <h1>Book</h1>
      {rows(null, 0)}
      {scene ? (
        <button
          className="primary new-scene"
          onClick={async () => {
            const chapter = nodes.find((node) => node.id === scene.id)?.parentId;
            if (!chapter) return;
            await createNode(chapter, "scene", "New scene");
            write();
          }}
        >
          New scene
        </button>
      ) : null}
      {menu && (
        <section className="phone-sheet" aria-label="Book options">
          <button className="texty" onClick={() => setMenu(null)}>
            Done
          </button>
          <h2>{menu.title}</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) {
                void renameNode(menu.id, name.trim());
                setMenu(null);
              }
            }}
          >
            <input aria-label="New title" value={name} onChange={(e) => setName(e.target.value)} />
            <button>Rename</button>
          </form>
          {menu.kind !== "scene" && (
            <button
              onClick={() => {
                const kind =
                  menu.kind === "series" ? "book" : menu.kind === "book" ? "chapter" : "scene";
                void createNode(menu.id, kind, "New " + kind);
                setMenu(null);
              }}
            >
              Add {menu.kind === "series" ? "book" : menu.kind === "book" ? "chapter" : "scene"}
            </button>
          )}
          <button disabled={index <= 0} onClick={() => move(-1)}>
            Move up
          </button>
          <button disabled={index >= peers.length - 1} onClick={() => move(1)}>
            Move down
          </button>
          {menu.kind === "scene" && (
            <label>
              Move to chapter
              <select
                value={menu.parentId ?? ""}
                onChange={(e) => {
                  const parent = e.target.value;
                  void moveNode(menu.id, parent, [
                    ...childrenOf(nodes, parent, "scene").map((n) => n.id),
                    menu.id,
                  ]);
                  setMenu(null);
                }}
              >
                {nodes
                  .filter((n) => n.kind === "chapter")
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <button
            onClick={() => {
              if (confirm) {
                void deleteNode(menu.id);
                setMenu(null);
              } else setConfirm(true);
            }}
          >
            {confirm ? "Yes, move it to the trash" : "Move to the trash"}
          </button>
        </section>
      )}
    </>
  );
}
