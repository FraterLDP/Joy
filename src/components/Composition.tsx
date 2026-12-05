import { useEffect, useMemo, useState } from "react";
import { aiAvailable } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { repeatedNewNames } from "@/data/focus";
import { defaultProjectAi } from "@/data/types";
import { fieldsFor } from "@/data/templates";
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
  const snapshotChapter = useProject((state) => state.snapshotChapter);
  const snapshotProject = useProject((state) => state.snapshotProject);
  const removeSnapshot = useProject((state) => state.removeSnapshot);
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
  const maps = useWorld((state) => state.bundle.maps);
  const saveEntry = useWorld((state) => state.saveEntry);
  const saveMap = useWorld((state) => state.saveMap);
  const [passed, setPassed] = useState<string[]>([]);
  const [importOpen] = useState(() => sessionStorage.getItem("joy-open-import") === "1");
  useEffect(() => {
    sessionStorage.removeItem("joy-open-import");
  }, []);
  const offer = useMemo(() => {
    if (!scene) return null;
    const known = entries.map((entry) => ({
      id: entry.id,
      name: entry.title,
      aliases: entry.aliases,
    }));
    const name = repeatedNewNames(scene.body, known).find(
      (candidate) => !passed.includes(candidate),
    );
    if (name) return { kind: "name" as const, name };
    const place = entries.find(
      (entry) =>
        entry.entryType === "place" &&
        !passed.includes(entry.id) &&
        scene.body.toLowerCase().includes(entry.title.toLowerCase()) &&
        !maps.some((map) => map.pins.some((pin) => pin.entryId === entry.id)),
    );
    return place ? { kind: "place" as const, place } : null;
  }, [entries, maps, passed, scene]);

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
                <div className="actions">
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => void takeSnapshot("Snapshot")}
                  >
                    Snapshot scene
                  </button>
                  <button className="ghost" type="button" onClick={() => void snapshotChapter()}>
                    Snapshot chapter
                  </button>
                  <button className="ghost" type="button" onClick={() => void snapshotProject()}>
                    Snapshot project
                  </button>
                </div>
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
              <div className="snapshot-list">
                <p className="kind">Versions</p>
                <ul className="recent">
                  {scene.snapshots.map((snapshot) => (
                    <li key={snapshot.id}>
                      <button type="button" onClick={() => void openCompare(snapshot.id)}>
                        {snapshot.label}
                        <span className="quiet">
                          {" "}
                          · {snapshot.wordCount} words ·{" "}
                          {snapshot.created.slice(0, 16).replace("T", " ")}
                        </span>
                      </button>
                      <button
                        className="texty"
                        type="button"
                        onClick={() => void removeSnapshot(snapshot.id)}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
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
              <>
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
                {aiAvailable() ? (
                  <AskBox
                    label="Ask the margin"
                    purpose="Margin note"
                    question="Leave a short note about this scene. Do not rewrite the prose."
                    ai={opened.manifest.ai ?? defaultProjectAi()}
                    source={{
                      entries: entries.map((entry) => ({
                        id: entry.id,
                        title: entry.title,
                        entryType: entry.entryType,
                        body: entry.body,
                      })),
                      scenes: [{ id: scene.id, title: sceneTitle, body: scene.body }],
                    }}
                    onAnswer={(text) => useUi.getState().requestCapture(text)}
                  />
                ) : null}
              </>
            )}
          </>
        ) : (
          <div className="page-column">
            <h1>Choose a scene</h1>
            <p className="lede">Or add one from the binder. The page will be empty until you do.</p>
          </div>
        )}
        {offer ? (
          <div className="offer">
            <p>
              {offer.kind === "name"
                ? `${offer.name} keeps returning. A character card?`
                : `${offer.place.title} is on the page. Pin it to a map?`}
            </p>
            <button
              className="primary"
              type="button"
              onClick={() => {
                if (offer.kind === "name") {
                  const now = new Date().toISOString();
                  void saveEntry({
                    id: crypto.randomUUID(),
                    entryType: "character",
                    title: offer.name,
                    aliases: [],
                    tags: [],
                    secret: false,
                    spoilerLevel: 0,
                    fields: fieldsFor("character", []),
                    progressions: [],
                    links: [],
                    body: "",
                    created: now,
                    updated: now,
                  });
                  setPassed((current) => [...current, offer.name]);
                  return;
                }
                const map = maps[0];
                const layer = map?.layers[0] ?? { id: "base", name: "Places", visible: true };
                void saveMap({
                  id: map?.id ?? crypto.randomUUID(),
                  title: map?.title ?? "Places",
                  parentId: map?.parentId ?? null,
                  imageName: map?.imageName ?? null,
                  layers: map?.layers.length ? map.layers : [layer],
                  regions: map?.regions ?? [],
                  pins: [
                    ...(map?.pins ?? []),
                    {
                      id: crypto.randomUUID(),
                      x: 0.5,
                      y: 0.5,
                      layerId: layer.id,
                      entryId: offer.place.id,
                      childMapId: null,
                      label: offer.place.title,
                    },
                  ],
                });
                setPassed((current) => [...current, offer.place.id]);
              }}
            >
              {offer.kind === "name" ? "Add a card" : "Pin it"}
            </button>
            <button
              className="ghost"
              type="button"
              onClick={() =>
                setPassed((current) => [
                  ...current,
                  offer.kind === "name" ? offer.name : offer.place.id,
                ])
              }
            >
              Not now
            </button>
          </div>
        ) : null}
        <details className="import-panel" open={importOpen || undefined}>
          <summary>Import and continuity</summary>
          <ImportReview />
          <ContinuityPanel />
        </details>
      </div>
    </div>
  );
}
