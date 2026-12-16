/** A manuscript item waiting in `.joy/trash/`, with the place it came from. */
export interface TrashItem {
  id: string;
  nodeId: string;
  kind: string;
  title: string;
  parentId: string | null;
  parentTitle: string;
  order: number;
  deletedAt: string;
  relativePath: string;
}

/**
 * Where a restored item belongs. The original parent wins when it is still in
 * the project. Otherwise a scene looks for a chapter, a chapter for a book,
 * and a book for a series.
 */
export function restoreParent(
  nodes: { id: string; kind: string }[],
  item: { kind: string; parentId: string | null },
): string | null {
  if (item.parentId && nodes.some((node) => node.id === item.parentId)) return item.parentId;
  const want =
    item.kind === "scene"
      ? "chapter"
      : item.kind === "chapter"
        ? "book"
        : item.kind === "book"
          ? "series"
          : "";
  if (!want) return null;
  return nodes.find((node) => node.kind === want)?.id ?? null;
}
