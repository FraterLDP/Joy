import { useEffect, useState } from "react";
import { fixMechanical, platformChecklist, preflight, type PreflightIssue } from "@/data/preflight";
import { picturesIn, printedSize } from "@/data/pictures";
import type { MarginNote } from "@/data/types";
import { countWords } from "@/data/words";
import { projectApi } from "@/persistence/api";
import { holdEditor, releaseEditor } from "@/state/editorBridge";
import { loadPictures } from "@/state/pictures";
import { useProject } from "@/state/project";

interface LoadedScene {
  id: string;
  title: string;
  body: string;
  notes: MarginNote[];
  chapterTitle: string;
}

/** A plain list of export problems and the store checklists. Fixes can be undone. */
export function PreflightPanel({ bookId, onClose }: { bookId: string; onClose: () => void }) {
  const opened = useProject((state) => state.opened);
  const [issues, setIssues] = useState<PreflightIssue[]>([]);
  const [scenes, setScenes] = useState<LoadedScene[]>([]);
  const [copyright, setCopyright] = useState("");
  const [undo, setUndo] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");

  const load = async () => {
    if (!opened) return;
    const nodes = opened.nodes;
    const book = nodes.find((node) => node.id === bookId);
    const chapters = nodes
      .filter((node) => node.kind === "chapter" && node.parentId === bookId)
      .sort((a, b) => a.order - b.order);
    const client = await projectApi();
    const compile = await client.loadCompile(opened.path);
    const bookCompile = compile.books[bookId];
    const loaded: LoadedScene[] = [];
    const chapterInput = [];
    for (const chapter of chapters) {
      const chapterScenes = nodes
        .filter((node) => node.kind === "scene" && node.parentId === chapter.id)
        .sort((a, b) => a.order - b.order);
      const rows = [];
      for (const scene of chapterScenes) {
        const content = await client.readScene(opened.path, scene.id);
        loaded.push({
          id: scene.id,
          title: scene.title,
          body: content.body,
          notes: content.notes,
          chapterTitle: chapter.title,
        });
        rows.push({ id: scene.id, title: scene.title, body: content.body });
      }
      chapterInput.push({ title: chapter.title, scenes: rows });
    }
    const pictures = await loadPictures(
      opened.path,
      loaded.map((scene) => scene.body),
    );
    // The room for a picture on a 6 by 9 page, the largest of the usual sizes.
    const images = loaded.flatMap((scene) =>
      picturesIn(scene.body).flatMap((name) => {
        const picture = pictures[name];
        if (!picture) return [];
        const widthIn = printedSize(picture, 4.9, 7.5).width;
        const { width: widthPx, height: heightPx } = picture;
        return [{ sceneId: scene.id, name, widthPx, heightPx, widthIn }];
      }),
    );
    const input = {
      images,
      title: book?.title ?? "",
      chapterHeadings: bookCompile?.chapterHeadings !== false,
      copyright: bookCompile?.copyright ?? "",
      chapters: chapterInput,
    };
    setScenes(loaded);
    setCopyright(input.copyright);
    setIssues(preflight(input));
    return input;
  };

  useEffect(() => {
    // The scene text is on disk. This reads it once for the open book.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, opened?.path]);

  const grouped = new Map<string, LoadedScene[]>();
  for (const scene of scenes) {
    const list = grouped.get(scene.chapterTitle) ?? [];
    list.push(scene);
    grouped.set(scene.chapterTitle, list);
  }
  const accurate = platformChecklist(
    {
      title: opened?.nodes.find((node) => node.id === bookId)?.title ?? "",
      chapterHeadings: !issues.some((issue) => issue.code === "missing-heading"),
      copyright,
      chapters: [...grouped.entries()].map(([title, rows]) => ({
        title,
        scenes: rows.map((row) => ({ id: row.id, title: row.title, body: row.body })),
      })),
    },
    issues,
  );

  async function fix() {
    if (!opened) return;
    const client = await projectApi();
    const previous: Record<string, string> = {};
    for (const scene of scenes) {
      const next = fixMechanical(scene.body);
      if (next === scene.body) continue;
      const node = opened.nodes.find((item) => item.id === scene.id);
      if (!node) continue;
      previous[scene.id] = scene.body;
      await holdEditor(scene.id);
      try {
        const replaced = await client.replaceSceneText(
          opened.path,
          scene.id,
          next,
          countWords(next),
          scene.notes,
          node,
          "Before preflight fix",
        );
        if (useProject.getState().scene?.id === scene.id) {
          useProject.getState().sceneChanged(replaced, countWords(next));
        }
      } finally {
        releaseEditor(scene.id);
      }
    }
    setUndo(previous);
    setNote(Object.keys(previous).length ? "Fixed quotes and double spaces." : "Nothing to fix.");
    await load();
  }

  async function restore() {
    if (!opened) return;
    const client = await projectApi();
    for (const [id, body] of Object.entries(undo)) {
      const scene = scenes.find((item) => item.id === id);
      const node = opened.nodes.find((item) => item.id === id);
      if (!scene || !node) continue;
      await holdEditor(id);
      try {
        const replaced = await client.replaceSceneText(
          opened.path,
          id,
          body,
          countWords(body),
          scene.notes,
          node,
          "Undo preflight",
        );
        if (useProject.getState().scene?.id === id) {
          useProject.getState().sceneChanged(replaced, countWords(body));
        }
      } finally {
        releaseEditor(id);
      }
    }
    setUndo({});
    setNote("Undone.");
    await load();
  }

  return (
    <section aria-label="Preflight">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onClose}>
          Back to Publish
        </button>
        <span>Check before export</span>
      </header>
      {issues.length === 0 ? <p className="quiet">Nothing to flag.</p> : null}
      <ul className="event-list">
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${issue.sceneId ?? "book"}-${index}`}>{issue.message}</li>
        ))}
      </ul>
      {accurate.map((list) => (
        <div key={list.platform}>
          <h2>{list.platform}</h2>
          <ul className="event-list">
            {list.items.map((item) => (
              <li key={item.label}>
                {item.ok ? "Ready" : "Look"} — {item.label}. {item.detail}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="actions">
        <button className="primary" type="button" onClick={() => void fix()}>
          Fix quotes and double spaces
        </button>
        {Object.keys(undo).length ? (
          <button className="ghost" type="button" onClick={() => void restore()}>
            Undo
          </button>
        ) : null}
      </div>
      {note ? <p role="status">{note}</p> : null}
    </section>
  );
}
