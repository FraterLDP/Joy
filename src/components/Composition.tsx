import { sessionWords, useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { ContinuityPanel } from "@/modules/canon/ContinuityPanel";
import { ImportReview } from "@/modules/canon/ImportReview";
import { Binder } from "./Binder";
import { CompareView } from "./CompareView";
import { SceneEditor } from "./SceneEditor";

export function Composition() {
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const saveState = useProject((state) => state.saveState);
  const compare = useProject((state) => state.compare);
  const features = opened?.manifest.features;
  const baselines = useProject((state) => state.baselines);
  const liveWords = useProject((state) => state.liveWords);
  const renameNode = useProject((state) => state.renameNode);
  const saveScene = useProject((state) => state.saveScene);
  const markDirty = useProject((state) => state.markDirty);
  const setLiveWords = useProject((state) => state.setLiveWords);
  const takeSnapshot = useProject((state) => state.takeSnapshot);
  const openCompare = useProject((state) => state.openCompare);
  const closeCompare = useProject((state) => state.closeCompare);
  const restoreSnapshot = useProject((state) => state.restoreSnapshot);
  const updateGoal = useProject((state) => state.updateGoal);
  const entries = useWorld((state) => state.bundle.entries);
  const sceneTitle = opened?.nodes.find((node) => node.id === scene?.id)?.title ?? "";
  const showNotes = Boolean(features?.marginNotes && scene && !compare);
  const words = sessionWords({ baselines, opened, scene, liveWords });
  const goal = opened?.manifest.sessionGoalWords ?? 500;
  const reached = words >= goal;

  if (!opened || !features) return null;

  return (
    <div className="composition">
      <Binder />
      <div className={showNotes ? "page with-notes" : "page"}>
        {scene ? (
          <>
            <header className="page-head">
              <input
                key={scene.id}
                className="title-input"
                aria-label="Scene title"
                defaultValue={sceneTitle}
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next && next !== sceneTitle) void renameNode(scene.id, next);
                }}
              />
              <span className="quiet">
                {features.wordCount ? `${liveWords.toLocaleString()} words` : null}
                {features.wordCount ? " · " : null}
                {saveState === "saving" ? "Saving" : saveState === "dirty" ? "Unsaved" : "Saved"}
              </span>
              {features.snapshots && !compare ? (
                <button
                  className="ghost"
                  type="button"
                  onClick={() => void takeSnapshot("Snapshot")}
                >
                  Snapshot
                </button>
              ) : null}
            </header>
            {features.sessionGoals ? (
              <div className="goal">
                <div className="goal-track" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, Math.max(0, (words / goal) * 100))}%` }} />
                </div>
                <label>
                  {reached
                    ? "Session goal reached"
                    : `${Math.max(0, words).toLocaleString()} words this session`}
                  <span>Goal</span>
                  <input
                    type="number"
                    min={1}
                    aria-label="Session goal in words"
                    value={goal}
                    onChange={(event) => void updateGoal(Number(event.target.value))}
                  />
                </label>
              </div>
            ) : null}
            {features.snapshots && !compare && scene.snapshots.length > 0 ? (
              <ul className="recent snapshot-list">
                {scene.snapshots.map((snapshot) => (
                  <li key={snapshot.id}>
                    <button type="button" onClick={() => void openCompare(snapshot.id)}>
                      {snapshot.label}
                      <span className="quiet"> · {snapshot.wordCount} words</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {compare ? (
              <CompareView
                label={compare.label}
                before={compare.body}
                after={scene.body}
                onBack={closeCompare}
                onRestore={() => void restoreSnapshot(compare.id)}
                mentions={entries.map((entry) => ({
                  id: entry.id,
                  name: entry.title,
                  aliases: entry.aliases,
                }))}
              />
            ) : (
              <SceneEditor
                key={scene.id}
                scene={scene}
                notesEnabled={features.marginNotes}
                onDirty={markDirty}
                onWords={setLiveWords}
                onSave={saveScene}
                mentions={entries.map((entry) => ({
                  id: entry.id,
                  name: entry.title,
                  aliases: entry.aliases,
                }))}
                onOpenMention={(id) => {
                  useWorld.getState().openEntry(id);
                  useUi.getState().setSection("world");
                }}
              />
            )}
          </>
        ) : (
          <div className="page-column">
            <h1>Choose a scene</h1>
            <p className="lede">Or add one from the binder. The page will be empty until you do.</p>
          </div>
        )}
        <details className="import-panel">
          <summary>Import and continuity</summary>
          <ImportReview />
          <ContinuityPanel />
        </details>
      </div>
    </div>
  );
}
