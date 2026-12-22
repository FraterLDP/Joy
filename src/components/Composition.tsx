import { useMemo, useState, type ReactNode } from "react";
import { aiAvailable, AskSelection, WritingChat, WritingChatButton } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { repeatedNewNames } from "@/data/focus";
import { pinPlace } from "@/data/mapPins";
import { fieldsFor } from "@/data/templates";
import { usePreflightBook } from "@/state/preflight";
import { useStyleReport } from "@/state/styleReport";
import { sessionWords, useProject } from "@/state/project";
import { bookWordCount } from "@/data/history";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { ContinuityPanel } from "@/modules/canon/ContinuityPanel";
import type { NodeMeta } from "@/data/types";
import { conflictsForScene } from "@/data/continuity";
import { useContinuity } from "@/modules/canon/useContinuity";
import { besideDocuments } from "@/data/splitPane";
import { ChapterEditor } from "./ChapterEditor";
import { CompareView } from "./CompareView";
import { IconClock } from "./Icons";
import { PopoverPanel } from "./Popover";
import { usePopover } from "./usePopover";
import { PreflightPanel } from "./PreflightPanel";
import { StyleReportPanel } from "./StyleReportPanel";
import { ReadAloudButton } from "./ReadAloudButton";
import { SceneEditor } from "./SceneEditor";
import { SceneSynopsis } from "./SceneSynopsis";
import { ManuscriptOutline } from "./ManuscriptOutline";
import { VersionReview } from "./VersionReview";
import { useVersionImport } from "@/state/versionImport";
import { SceneSuggestions } from "./SuggestionCards";
import { openSuggestions, suggestionsForScene } from "@/data/suggestions";
import { useSuggestions } from "@/state/suggestions";
import { TopBar } from "./TopBar";

export function Composition() {
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const saveState = useProject((state) => state.saveState);
  const compare = useProject((state) => state.compare);
  const sceneEpoch = useProject((state) => state.sceneEpoch);
  const suggestionFile = useSuggestions((state) => state.file);
  const features = opened?.manifest.features;
  const baselines = useProject((state) => state.baselines);
  const liveWords = useProject((state) => state.liveWords);
  const renameNode = useProject((state) => state.renameNode);
  const saveScene = useProject((state) => state.saveScene);
  const keepVersion = useProject((state) => state.keepVersion);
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
  const history = useProject((state) => state.history);
  const ignoreWord = useProject((state) => state.ignoreWord);
  const entries = useWorld((state) => state.bundle.entries);
  const prose = useWorld((state) => state.prose);
  const continuityOpen = useContinuity().open;
  const sceneTitle = opened?.nodes.find((node) => node.id === scene?.id)?.title ?? "";
  const words = sessionWords({ baselines, opened, scene, liveWords });
  const goal = opened?.manifest.sessionGoalWords ?? 500;
  const reached = words >= goal;
  const maps = useWorld((state) => state.bundle.maps);
  const saveEntry = useWorld((state) => state.saveEntry);
  const saveMap = useWorld((state) => state.saveMap);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSelection, setChatSelection] = useState<{ sceneId: string; text: string } | null>(
    null,
  );
  const [passed, setPassed] = useState<string[]>([]);
  const [outline, setOutline] = useState(false);
  const editingChapterId = useProject((state) => state.editingChapterId);
  const editChapter = useProject((state) => state.editChapter);
  const [beside, setBeside] = useState("");
  const preflightBook = usePreflightBook((state) => state.bookId);
  const closePreflight = usePreflightBook((state) => state.close);
  const styleBook = useStyleReport((state) => state.bookId);
  const closeStyle = useStyleReport((state) => state.close);
  const reviewingVersion = useVersionImport((state) => state.target !== null);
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

  const nodes = opened.nodes;
  const sceneNode = nodes.find((node) => node.id === scene?.id);
  const chapterNode = nodes.find((node) => node.id === sceneNode?.parentId);
  const bookNode = nodes.find((node) => node.id === chapterNode?.parentId);
  const bookGoal = bookNode ? history.books[bookNode.id] : undefined;
  const bookTotal = bookNode
    ? bookWordCount(nodes, bookNode.id, scene ? { id: scene.id, words: liveWords } : undefined)
    : 0;
  const bookLine = bookGoal?.target
    ? `Book ${bookTotal.toLocaleString()} of ${bookGoal.target.toLocaleString()}${bookGoal.deadline ? ` · due ${bookGoal.deadline}` : ""} · `
    : bookGoal?.deadline
      ? `Due ${bookGoal.deadline} · `
      : "";
  const siblings = sceneNode ? siblingScenes(nodes, sceneNode) : [];
  const position = sceneNode ? siblings.findIndex((node) => node.id === sceneNode.id) + 1 : 0;
  const saveText = saveState === "saving" ? "Saving" : saveState === "dirty" ? "Unsaved" : "Saved";
  const mentionList = entries.map((entry) => ({
    id: entry.id,
    name: entry.title,
    aliases: entry.aliases,
  }));
  const offerCard = offer ? (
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
          void saveMap(
            pinPlace(
              map ?? null,
              { id: offer.place.id, title: offer.place.title },
              {
                mapId: map?.id ?? crypto.randomUUID(),
                layerId: map?.layers[0]?.id ?? crypto.randomUUID(),
                pinId: crypto.randomUUID(),
              },
            ),
          );
          setPassed((current) => [...current, offer.place.id]);
        }}
      >
        {offer.kind === "name" ? "Add a card" : "Pin it"}
      </button>
      <button
        className="ghost"
        type="button"
        onClick={() =>
          setPassed((current) => [...current, offer.kind === "name" ? offer.name : offer.place.id])
        }
      >
        Not now
      </button>
    </div>
  ) : null;
  const askMargin =
    aiAvailable() && scene ? (
      <div className="note-item ask">
        <p className="quote">Pioneer</p>
        <AskBox
          label="Ask the margin"
          purpose="Margin note"
          question="Leave a short note about this scene. Do not rewrite the prose."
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
      </div>
    ) : null;
  const claudeHere = scene ? suggestionsForScene(suggestionFile, scene.id).length : 0;
  const claudeWaiting = openSuggestions(suggestionFile).length;
  const hasMargin =
    features.marginNotes ||
    features.continuity ||
    Boolean(askMargin) ||
    Boolean(offerCard) ||
    claudeHere > 0;

  return (
    <div className="composition view">
      <TopBar focus="primary">
        <ol className="crumbs" aria-label="Where you are">
          {bookNode ? <li>{bookNode.title}</li> : null}
          {chapterNode ? <li>{chapterNode.title}</li> : null}
          {sceneNode ? <li aria-current="page">{sceneNode.title}</li> : null}
        </ol>
        <span className="spacer" />
        {scene ? (
          <div className="status">
            {features.sessionGoals ? (
              <GoalRing
                words={words}
                goal={goal}
                sceneWords={features.wordCount ? liveWords : null}
                onGoal={(value) => void updateGoal(value)}
              />
            ) : null}
            <span>
              {features.sessionGoals
                ? reached
                  ? "Session goal reached · "
                  : `${Math.max(0, words).toLocaleString()} of ${goal.toLocaleString()} · `
                : features.wordCount
                  ? `${liveWords.toLocaleString()} words · `
                  : null}
              {bookLine}
              {saveText}
            </span>
          </div>
        ) : null}
        {import.meta.env.VITE_JOY_EDITION === "pioneer" ? (
          <WritingChatButton
            open={chatOpen}
            onOpen={(open) => {
              setChatSelection(null);
              setChatOpen(open);
            }}
          />
        ) : null}
        {claudeWaiting > claudeHere ? (
          <button
            type="button"
            className="ghost claude-waiting"
            onClick={() => {
              useUi.getState().setSection("settings");
              requestAnimationFrame(() =>
                document.getElementById("suggestions")?.scrollIntoView({ block: "start" }),
              );
            }}
          >
            {claudeWaiting === 1
              ? "1 suggestion from Claude"
              : `${claudeWaiting} suggestions from Claude`}
          </button>
        ) : null}
        {opened ? (
          <button className="ghost" type="button" onClick={() => setOutline((open) => !open)}>
            {outline ? "Back to the page" : "Manuscript outline"}
          </button>
        ) : null}
        {editingChapterId ? (
          <button className="ghost" type="button" onClick={() => void editChapter(null)}>
            Back to the scene
          </button>
        ) : null}
        {scene && !editingChapterId && !compare ? <ReadAloudButton pageText={scene.body} /> : null}
        {scene && !editingChapterId && !compare ? (
          <button
            className="ghost"
            type="button"
            onClick={() => {
              if (beside) {
                setBeside("");
                return;
              }
              const docs = besideDocuments(
                nodes,
                prose
                  .filter((doc) => doc.kind === "scene")
                  .map((doc) => ({ id: doc.id, body: doc.body })),
                entries.map((entry) => ({ id: entry.id, title: entry.title, body: entry.body })),
                scene.id,
              );
              setBeside(docs[0]?.key ?? "open");
            }}
          >
            {beside ? "One page" : "Split view"}
          </button>
        ) : null}
        {scene && features.snapshots && !compare && !outline ? (
          <VersionsMenu
            snapshots={scene.snapshots}
            onScene={() => void takeSnapshot("Snapshot")}
            onChapter={() => void snapshotChapter()}
            onProject={() => void snapshotProject()}
            onCompare={(id) => void openCompare(id)}
            onRemove={(id) => void removeSnapshot(id)}
          />
        ) : null}
      </TopBar>
      {styleBook && opened ? (
        <div className="work no-margin">
          <div className="gutter" />
          <div className="page-column compare-span">
            <StyleReportPanel bookId={styleBook} onClose={closeStyle} />
          </div>
        </div>
      ) : preflightBook && opened ? (
        <div className="work no-margin">
          <div className="gutter" />
          <div className="page-column compare-span">
            <PreflightPanel bookId={preflightBook} onClose={closePreflight} />
          </div>
        </div>
      ) : reviewingVersion && opened ? (
        <div className="work no-margin">
          <div className="gutter" />
          <div className="page-column compare-span">
            <VersionReview />
          </div>
        </div>
      ) : outline && opened ? (
        <ManuscriptOutline path={opened.path} nodes={opened.nodes} />
      ) : (
        <div className={hasMargin && scene && !compare && !beside ? "work" : "work no-margin"}>
          <div className="gutter">
            {sceneNode && siblings.length > 0 ? (
              <p>
                Scene {position} of {siblings.length}
              </p>
            ) : null}
            {scene && features.wordCount && features.sessionGoals ? (
              <p>{liveWords.toLocaleString()} words</p>
            ) : null}
          </div>
          {editingChapterId && opened ? (
            <ChapterEditor
              key={editingChapterId}
              path={opened.path}
              chapterId={editingChapterId}
              sceneNodes={nodes
                .filter((node) => node.kind === "scene" && node.parentId === editingChapterId)
                .sort((a, b) => a.order - b.order)}
              proofreading={{
                enabled: features.liveProofreading ?? true,
                dictionary: opened.manifest.dictionary ?? [],
                spelling: opened.manifest.spelling || "any",
                mentions: mentionList,
                onIgnoreWord: (word) => void ignoreWord(word),
              }}
            />
          ) : scene ? (
            compare ? (
              <div className="page-column compare-span">
                <CompareView
                  label={compare.label}
                  before={compare.body}
                  after={scene.body}
                  onBack={closeCompare}
                  onRestore={() => void restoreSnapshot(compare.id)}
                  mentions={mentionList}
                  conflicts={scene ? conflictsForScene(continuityOpen, scene.id) : []}
                />
              </div>
            ) : (
              <SplitFrame
                open={Boolean(beside)}
                docs={besideDocuments(
                  nodes,
                  prose
                    .filter((doc) => doc.kind === "scene")
                    .map((doc) => ({ id: doc.id, body: doc.body })),
                  entries.map((entry) => ({
                    id: entry.id,
                    title: entry.title,
                    body: entry.body,
                  })),
                  scene.id,
                )}
                value={beside === "open" ? "" : beside}
                onChange={setBeside}
                onClose={() => setBeside("")}
              >
                <SceneEditor
                  key={`${scene.id}:${sceneEpoch}`}
                  scene={scene}
                  notesEnabled={features.marginNotes}
                  liveProofreading={features.liveProofreading ?? true}
                  dictionary={opened.manifest.dictionary ?? []}
                  spelling={opened.manifest.spelling || "any"}
                  onIgnoreWord={(word) => void ignoreWord(word)}
                  onDirty={markDirty}
                  onWords={setLiveWords}
                  onSave={saveScene}
                  onKeepVersion={keepVersion}
                  mentions={mentionList}
                  onOpenMention={(id) => {
                    useWorld.getState().openEntry(id);
                    useUi.getState().setSection("world");
                  }}
                  showMargin={hasMargin && !beside}
                  selectionAction={
                    import.meta.env.VITE_JOY_EDITION === "pioneer"
                      ? (text) => (
                          <AskSelection
                            onAsk={() => {
                              setChatSelection({ sceneId: scene.id, text });
                              setChatOpen(true);
                            }}
                          />
                        )
                      : undefined
                  }
                  header={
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
                  }
                  marginTop={
                    <>
                      <SceneSynopsis
                        key={scene.id}
                        scene={scene}
                        chapterId={sceneNode?.parentId ?? null}
                      />
                      <SceneSuggestions />
                      <ContinuityPanel />
                    </>
                  }
                  marginBottom={
                    <>
                      {askMargin}
                      {offerCard}
                    </>
                  }
                />
              </SplitFrame>
            )
          ) : (
            <div className="page-column">
              <h1>Choose a scene</h1>
              <p className="lede">
                Or add one from the binder. The page will be empty until you do.
              </p>
            </div>
          )}
        </div>
      )}
      {import.meta.env.VITE_JOY_EDITION === "pioneer" ? (
        <WritingChat
          open={chatOpen}
          onOpen={(open) => {
            setChatSelection(null);
            setChatOpen(open);
          }}
          selection={chatSelection}
        />
      ) : null}
    </div>
  );
}

function SplitFrame({
  open,
  docs,
  value,
  onChange,
  onClose,
  children,
}: {
  open: boolean;
  docs: { key: string; title: string; body: string; kind: string }[];
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return children;
  const other = docs.find((doc) => doc.key === value);
  return (
    <div className="page-column compare-span">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onClose}>
          Close the other page
        </button>
        <label className="field">
          Other page
          <select
            aria-label="Other page"
            value={value}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="">Choose</option>
            {docs.map((doc) => (
              <option key={doc.key} value={doc.key}>
                {doc.kind === "entry" ? `Wiki · ${doc.title}` : doc.title}
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="compare-columns">
        <article>{children}</article>
        <article>
          <h2>{other?.title ?? "Other page"}</h2>
          {other?.body ? other.body : <p className="quiet">Nothing on this page yet.</p>}
        </article>
      </div>
    </div>
  );
}

function siblingScenes(nodes: NodeMeta[], scene: NodeMeta): NodeMeta[] {
  return nodes
    .filter((node) => node.kind === "scene" && node.parentId === scene.parentId)
    .sort((a, b) => a.order - b.order);
}

function GoalRing({
  words,
  goal,
  sceneWords,
  onGoal,
}: {
  words: number;
  goal: number;
  sceneWords: number | null;
  onGoal: (words: number) => void;
}) {
  const { open, setOpen, anchor, trigger } = usePopover();
  const share = Math.min(1, Math.max(0, words / Math.max(1, goal)));
  const radius = 9.25;
  const length = 2 * Math.PI * radius;
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className="ring-button"
        type="button"
        aria-label={`Session goal: ${Math.max(0, words)} of ${goal} words`}
        title="Session goal"
        aria-expanded={open}
        aria-controls="goal-popover"
        onClick={() => setOpen(!open)}
      >
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
          <circle className="ring-track" cx="13" cy="13" r={radius} fill="none" strokeWidth="3.5" />
          <circle
            className="ring-value"
            cx="13"
            cy="13"
            r={radius}
            fill="none"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${share * length} ${length}`}
            transform="rotate(-90 13 13)"
            opacity={share > 0 ? 1 : 0}
          />
        </svg>
      </button>
      {open ? (
        <PopoverPanel id="goal-popover" label="Session goal" className="padded" autoFocus>
          <label className="form-row">
            <span>Goal</span>
            <input
              type="number"
              min={1}
              aria-label="Session goal in words"
              value={goal}
              onChange={(event) => onGoal(Number(event.target.value))}
            />
          </label>
          <p className="quiet" style={{ margin: 0 }}>
            {Math.max(0, words).toLocaleString()} words this session
            {sceneWords !== null ? ` · ${sceneWords.toLocaleString()} in this scene` : ""}
          </p>
        </PopoverPanel>
      ) : null}
    </div>
  );
}

function VersionsMenu({
  snapshots,
  onScene,
  onChapter,
  onProject,
  onCompare,
  onRemove,
}: {
  snapshots: { id: string; label: string; wordCount: number; created: string }[];
  onScene: () => void;
  onChapter: () => void;
  onProject: () => void;
  onCompare: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const { open, setOpen, anchor, trigger } = usePopover();
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className="ghost"
        type="button"
        aria-expanded={open}
        aria-controls="versions-menu"
        onClick={() => setOpen(!open)}
      >
        <IconClock />
        Versions
      </button>
      {open ? (
        <PopoverPanel id="versions-menu" label="Snapshots and saved copies">
          <button className="menu-item" type="button" onClick={onScene}>
            Snapshot scene
          </button>
          <button className="menu-item" type="button" onClick={onChapter}>
            Snapshot chapter
          </button>
          <button className="menu-item" type="button" onClick={onProject}>
            Snapshot project
          </button>
          <div className="menu-sep" />
          <p className="menu-label">This scene</p>
          {snapshots.length === 0 ? (
            <p className="quiet" style={{ margin: "0 8px 6px" }}>
              No snapshots yet.
            </p>
          ) : null}
          {snapshots.map((snapshot) => (
            <div className="version-row" key={snapshot.id}>
              <button
                className="menu-item"
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCompare(snapshot.id);
                }}
              >
                <span>
                  {snapshot.label}
                  <span className="meta">
                    <span className="visually-hidden"> · </span>
                    {snapshot.wordCount} words · {snapshot.created.slice(0, 16).replace("T", " ")}
                  </span>
                </span>
                <span className="hint">Compare</span>
              </button>
              <button className="texty" type="button" onClick={() => onRemove(snapshot.id)}>
                Remove
              </button>
            </div>
          ))}
        </PopoverPanel>
      ) : null}
    </div>
  );
}
