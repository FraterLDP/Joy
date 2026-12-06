import type { NodeMeta } from "./types";

export interface MovePlan {
  parentId: string | null;
  orderedIds: string[];
}

const parentKind: Record<string, string | null> = {
  series: null,
  book: "series",
  chapter: "book",
  scene: "chapter",
};

export function childrenOf(nodes: NodeMeta[], parentId: string | null, kind?: string): NodeMeta[] {
  return nodes
    .filter((node) => node.parentId === parentId && (kind === undefined || node.kind === kind))
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

export function planMove(nodes: NodeMeta[], activeId: string, overId: string): MovePlan | null {
  if (activeId === overId) return null;
  const active = nodes.find((node) => node.id === activeId);
  const over = nodes.find((node) => node.id === overId);
  if (!active || !over) return null;
  if (!(active.kind in parentKind)) return null;

  if (active.kind === "series") {
    if (over.kind !== "series") return null;
    const ids = childrenOf(nodes, null, "series").map((node) => node.id);
    return { parentId: null, orderedIds: reorder(ids, activeId, overId) };
  }

  const expected = parentKind[active.kind];
  if (over.kind === active.kind && over.parentId) {
    const ids = childrenOf(nodes, over.parentId, active.kind).map((node) => node.id);
    return { parentId: over.parentId, orderedIds: insertAt(ids, activeId, overId) };
  }
  if (over.kind === expected) {
    const ids = childrenOf(nodes, over.id, active.kind)
      .map((node) => node.id)
      .filter((id) => id !== activeId);
    ids.push(activeId);
    return { parentId: over.id, orderedIds: ids };
  }
  return null;
}

export function applyMove(nodes: NodeMeta[], activeId: string, plan: MovePlan): NodeMeta[] {
  const active = nodes.find((node) => node.id === activeId);
  if (!active) return nodes;
  const oldParent = active.parentId;
  let next = nodes.map((node) =>
    node.id === activeId ? { ...node, parentId: plan.parentId } : node,
  );
  next = next.map((node) => {
    const index = plan.orderedIds.indexOf(node.id);
    if (index >= 0) return { ...node, order: index };
    return node;
  });
  if (oldParent !== plan.parentId) {
    const left = next
      .filter((node) => node.kind === active.kind && node.parentId === oldParent)
      .sort((a, b) => a.order - b.order);
    const orders = new Map(left.map((node, index) => [node.id, index]));
    next = next.map((node) =>
      orders.has(node.id) ? { ...node, order: orders.get(node.id) ?? node.order } : node,
    );
  }
  return next;
}

function reorder(ids: string[], activeId: string, overId: string): string[] {
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0) return ids;
  const next = ids.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function insertAt(ids: string[], activeId: string, overId: string): string[] {
  const without = ids.filter((id) => id !== activeId);
  const index = without.indexOf(overId);
  if (index < 0) return ids;
  without.splice(index, 0, activeId);
  return without;
}
