import { useEffect, useState } from "react";
import { labelsText, parseLabels } from "@/data/sceneMeta";
import type { SceneContent } from "@/data/types";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

/** Plain fields in the existing margin. A designed synopsis card is still needed. */
export function SceneSynopsis({
  scene,
  chapterId,
}: {
  scene: SceneContent;
  chapterId: string | null;
}) {
  const [synopsis, setSynopsis] = useState(scene.synopsis);
  const [status, setStatus] = useState(scene.status);
  const [labels, setLabels] = useState(labelsText(scene.labels));
  const [chapterText, setChapterText] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!chapterId) return;
    const path = useProject.getState().opened?.path;
    if (!path) return;
    let live = true;
    void projectApi()
      .then((api) => api.readChapterBody(path, chapterId))
      .then((body) => {
        if (live) setChapterText(body);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [chapterId]);

  async function saveScene() {
    const opened = useProject.getState().opened;
    if (!opened) return;
    try {
      const next = await (
        await projectApi()
      ).writeSceneMeta(opened.path, scene.id, synopsis, status, parseLabels(labels));
      const current = useProject.getState().scene;
      if (current?.id === scene.id) useProject.setState({ scene: next });
      setNote("");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The scene fields could not be saved.");
    }
  }

  async function saveChapter() {
    const opened = useProject.getState().opened;
    if (!opened || !chapterId) return;
    try {
      const stored = await (
        await projectApi()
      ).writeChapterBody(opened.path, chapterId, chapterText);
      setChapterText(stored);
      setNote("");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The chapter synopsis could not be saved.");
    }
  }

  return (
    <details className="margin-section">
      <summary>Synopsis</summary>
      <label className="field">
        <span>Scene synopsis</span>
        <input
          aria-label="Scene synopsis"
          value={synopsis}
          onChange={(event) => setSynopsis(event.target.value)}
          onBlur={() => void saveScene()}
        />
      </label>
      <label className="field">
        <span>Status</span>
        <input
          aria-label="Scene status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          onBlur={() => void saveScene()}
        />
      </label>
      <label className="field">
        <span>Labels</span>
        <input
          aria-label="Scene labels"
          value={labels}
          placeholder="night, harbor"
          onChange={(event) => setLabels(event.target.value)}
          onBlur={() => void saveScene()}
        />
      </label>
      {chapterId ? (
        <label className="field">
          <span>Chapter synopsis</span>
          <input
            aria-label="Chapter synopsis"
            value={chapterText}
            onChange={(event) => setChapterText(event.target.value)}
            onBlur={() => void saveChapter()}
          />
        </label>
      ) : null}
      {note ? <p className="quiet">{note}</p> : null}
    </details>
  );
}
