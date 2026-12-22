import type { SavedAi } from "@/data/aiPolicy";
import type { NodeMeta } from "@/data/types";

/** One row for each book and chapter: what AI may read, and what it must never touch. */
export function AiAccess({
  ai,
  nodes,
  save,
}: {
  ai: SavedAi;
  nodes: NodeMeta[];
  save: (next: SavedAi) => void;
}) {
  const idsOf = (kind: "book" | "chapter") =>
    nodes.filter((node) => node.kind === kind).map((node) => node.id);
  const sealed = ai.sealedChapters ?? [];
  const books = nodes.filter((node) => node.kind === "book").sort((a, b) => a.order - b.order);

  function allow(node: NodeMeta, allowed: boolean) {
    const key = node.kind === "book" ? "bookIds" : "chapterIds";
    const all = idsOf(node.kind === "book" ? "book" : "chapter");
    const current = ai.context[key] ?? all;
    const next = allowed
      ? [...new Set([...current, node.id])]
      : current.filter((id) => id !== node.id);
    // Null means all of them, including ones added later.
    save({ ...ai, context: { ...ai.context, [key]: next.length === all.length ? null : next } });
  }

  function seal(node: NodeMeta, on: boolean) {
    save({
      ...ai,
      sealedChapters: on
        ? [...new Set([...sealed, node.id])]
        : sealed.filter((id) => id !== node.id),
    });
  }

  const canRead = (node: NodeMeta) => {
    const ids = node.kind === "book" ? ai.context.bookIds : ai.context.chapterIds;
    return ids === null || ids.includes(node.id);
  };

  return (
    <div className="ai-access">
      <h3>What AI may read</h3>
      <p className="quiet">
        While every box is ticked, chapters you add later are included too. Never use AI also stops
        connected apps from reading a chapter.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Chapter</th>
            <th scope="col">May read</th>
            <th scope="col">Never use AI</th>
          </tr>
        </thead>
        <tbody>
          {books.flatMap((book) => [
            <tr key={book.id} className="ai-access-book">
              <th scope="row">{book.title}</th>
              <td>
                <input
                  type="checkbox"
                  aria-label={`AI may read ${book.title}`}
                  checked={canRead(book)}
                  onChange={(event) => allow(book, event.target.checked)}
                />
              </td>
              <td />
            </tr>,
            ...nodes
              .filter((node) => node.kind === "chapter" && node.parentId === book.id)
              .sort((a, b) => a.order - b.order)
              .map((chapter) => (
                <tr key={chapter.id}>
                  <th scope="row">{chapter.title}</th>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`AI may read ${chapter.title}`}
                      checked={canRead(chapter) && !sealed.includes(chapter.id)}
                      disabled={sealed.includes(chapter.id)}
                      onChange={(event) => allow(chapter, event.target.checked)}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Never use AI on ${chapter.title}`}
                      checked={sealed.includes(chapter.id)}
                      onChange={(event) => seal(chapter, event.target.checked)}
                    />
                  </td>
                </tr>
              )),
          ])}
        </tbody>
      </table>
    </div>
  );
}
