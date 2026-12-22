import { useEffect, useState } from "react";
import {
  emptyBookCompile,
  emptyCompile,
  normalizeCompile,
  type BookCompile,
  type CompileFile,
} from "@/data/compile";
import { defaultBookId } from "@/data/importTarget";
import { errorMessage } from "@/lib/message";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { usePublish } from "@/state/publish";

/** One write at a time, so the last choice stays on disk. Page Design and Publish share it. */
let writes: Promise<unknown> = Promise.resolve();

/** The book being prepared, and the choices saved for it. */
export function useBookCompile() {
  const opened = useProject((state) => state.opened);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const picked = usePublish((state) => state.bookId);
  const [compile, setCompile] = useState<CompileFile | null>(null);
  const [note, setNote] = useState("");
  const path = opened?.path ?? "";

  useEffect(() => {
    if (!path) return;
    let live = true;
    // Waits for the other screen's last write, or it would read the choice before it.
    void writes
      .then(async () => (await projectApi()).loadCompile(path))
      .catch(() => emptyCompile())
      .then((file) => {
        if (live) setCompile(file);
      });
    return () => {
      live = false;
    };
  }, [path]);

  const books = opened?.nodes.filter((node) => node.kind === "book") ?? [];
  const bookId =
    books.find((book) => book.id === picked)?.id ??
    (opened ? defaultBookId(opened.nodes, activeId) : null);
  const book: BookCompile = (bookId ? compile?.books[bookId] : null) ?? emptyBookCompile();

  function change(next: BookCompile) {
    if (!compile || !bookId) return;
    setNote("");
    const file = { books: { ...compile.books, [bookId]: next } };
    setCompile(file);
    writes = writes
      .then(async () => (await projectApi()).writeCompile(path, normalizeCompile(file)))
      .catch((error: unknown) => setNote(`Could not save that choice. ${errorMessage(error)}`));
  }

  return {
    ready: opened !== null && compile !== null,
    path,
    books,
    bookId,
    title: books.find((item) => item.id === bookId)?.title ?? "",
    book,
    change,
    note,
    setNote,
  };
}
