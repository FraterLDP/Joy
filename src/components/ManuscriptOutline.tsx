import { useEffect, useState } from "react";
import { manuscriptOutline, type ManuscriptBook } from "@/data/outline";
import type { NodeMeta } from "@/data/types";
import { projectApi } from "@/persistence/api";

/** The plot outline's list, filled with the manuscript. */
export function ManuscriptOutline({ path, nodes }: { path: string; nodes: NodeMeta[] }) {
  const [books, setBooks] = useState<ManuscriptBook[] | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    void projectApi()
      .then(async (api) => {
        const [prose, cards] = await Promise.all([api.listProse(path), api.listSceneMeta(path)]);
        if (!live) return;
        setBooks(
          manuscriptOutline(
            nodes,
            cards,
            prose
              .filter((item) => item.kind === "chapter")
              .map((item) => ({ id: item.id, synopsis: item.body })),
          ),
        );
      })
      .catch((error: unknown) => {
        if (live)
          setNote(error instanceof Error ? error.message : "The outline could not be read.");
      });
    return () => {
      live = false;
    };
  }, [path, nodes]);

  if (note) return <p className="lede">{note}</p>;
  if (!books) return <p className="lede">The outline is loading.</p>;
  if (books.length === 0) return <p className="lede">This project has no book yet.</p>;

  return (
    <div className="world-main">
      {books.map((book) => (
        <section key={book.id}>
          <h2>{book.title}</h2>
          <p>
            <strong>{book.words.toLocaleString()} words.</strong>
          </p>
          {book.chapters.map((chapter) => (
            <section key={chapter.id}>
              <h2>{chapter.title}</h2>
              <p>
                <strong>{chapter.words.toLocaleString()} words.</strong>
                {chapter.synopsis ? ` ${chapter.synopsis}` : ""}
              </p>
              {chapter.scenes.map((scene) => (
                <SceneLine key={scene.id} scene={scene} />
              ))}
            </section>
          ))}
        </section>
      ))}
    </div>
  );
}

function SceneLine({
  scene,
}: {
  scene: {
    title: string;
    words: number;
    synopsis: string;
    status: string;
    labels: string[];
  };
}) {
  const labels = scene.labels.join(", ");
  return (
    <p>
      <strong>{scene.title}.</strong> {scene.words.toLocaleString()} words.
      {scene.status ? ` ${scene.status}.` : ""}
      {scene.synopsis ? ` ${scene.synopsis}` : ""}
      {labels ? ` ${labels}.` : ""}
    </p>
  );
}
