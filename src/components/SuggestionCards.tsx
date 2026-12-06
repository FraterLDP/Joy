import {
  kindLabel,
  staleEdits,
  suggestionsForScene,
  wordDiff,
  type SceneEdit,
  type Suggestion,
} from "@/data/suggestions";
import { useProject } from "@/state/project";
import { useSuggestions } from "@/state/suggestions";
import { useUi } from "@/state/ui";

function Diff({ edit }: { edit: SceneEdit }) {
  return (
    <p className="diff">
      {wordDiff(edit.find, edit.replace).map((part, index) =>
        part.kind === "same" ? (
          <span key={index}>{part.text}</span>
        ) : part.kind === "removed" ? (
          <del key={index}>{part.text}</del>
        ) : (
          <ins key={index}>{part.text}</ins>
        ),
      )}
    </p>
  );
}

function RevisionEdits({ item, sceneBody }: { item: Suggestion; sceneBody?: string }) {
  const busy = useSuggestions((state) => state.busy);
  const reviewEdits = useSuggestions((state) => state.reviewEdits);
  const edits = item.edits ?? [];
  const stale = sceneBody === undefined ? [] : staleEdits(sceneBody, edits);
  return (
    <ol className="edit-list">
      {edits.map((edit, index) => {
        const state = edit.status ?? "open";
        const changed = stale.includes(index);
        return (
          <li key={index} className={`edit-item ${state}`}>
            <Diff edit={edit} />
            {state !== "open" ? (
              <p className="quiet">{state === "accepted" ? "Accepted" : "Set aside"}</p>
            ) : (
              <div className="actions">
                {changed ? (
                  <p className="quiet">This passage changed since Claude suggested it.</p>
                ) : (
                  <button
                    type="button"
                    className="ghost"
                    disabled={busy}
                    aria-label={`Accept change ${index + 1}`}
                    onClick={() => void reviewEdits(item, [index], "accepted")}
                  >
                    Accept
                  </button>
                )}
                <button
                  type="button"
                  className="texty"
                  disabled={busy}
                  aria-label={`Reject change ${index + 1}`}
                  onClick={() => void reviewEdits(item, [index], "rejected")}
                >
                  Reject
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function detail(item: Suggestion): string {
  if (item.kind === "scene-edit") {
    const open = (item.edits ?? []).filter((edit) => (edit.status ?? "open") === "open").length;
    return `${item.sceneTitle || "A scene"} · ${open} ${open === 1 ? "change" : "changes"}`;
  }
  if (item.kind === "scene-new") return `In ${item.chapterTitle || "a chapter"}`;
  if (item.kind === "canon") return item.entryId ? "New text for an entry" : "New entry";
  if (item.kind === "timeline-event") {
    return `Year ${item.year ?? 0}, month ${item.month ?? 1}, day ${item.day ?? 1}`;
  }
  return "";
}

export function SuggestionCard({
  item,
  sceneBody,
  inScene = false,
}: {
  item: Suggestion;
  /** The open scene's text, to flag passages that changed since the suggestion. */
  sceneBody?: string;
  /** Shown in the scene's margin, next to the text it changes. */
  inScene?: boolean;
}) {
  const busy = useSuggestions((state) => state.busy);
  const accept = useSuggestions((state) => state.accept);
  const reject = useSuggestions((state) => state.reject);
  const openScene = () => {
    if (!item.sceneId) return;
    void useProject.getState().selectScene(item.sceneId);
    useUi.getState().setSection("composition");
  };
  const revision = item.kind === "scene-edit";
  const label = item.title || "Untitled";
  return (
    <article className="suggestion-card" aria-label={`${kindLabel(item.kind)}: ${label}`}>
      <p className="kind">From Claude · {kindLabel(item.kind)}</p>
      <strong>{label}</strong>
      {detail(item) ? <p className="quiet">{detail(item)}</p> : null}
      {revision && inScene ? <RevisionEdits item={item} sceneBody={sceneBody} /> : null}
      {!revision && item.body ? (
        <p className={item.kind === "scene-new" ? "suggestion-body long" : "suggestion-body"}>
          {item.body}
        </p>
      ) : null}
      {item.kind === "plot-card" && item.conflict ? (
        <p className="quiet">In the way: {item.conflict}</p>
      ) : null}
      <div className="actions">
        {revision && !inScene ? (
          <button type="button" className="primary" onClick={openScene}>
            Review in the scene
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void accept(item)}
          >
            {revision ? "Accept all" : "Accept"}
          </button>
        )}
        <button type="button" className="ghost" disabled={busy} onClick={() => void reject(item)}>
          {revision ? "Reject all" : "Reject"}
        </button>
      </div>
    </article>
  );
}

/** Claude's revisions and notes for the open scene, shown in its margin. */
export function SceneSuggestions() {
  const scene = useProject((state) => state.scene);
  const file = useSuggestions((state) => state.file);
  const note = useSuggestions((state) => state.note);
  if (!scene) return null;
  const items = suggestionsForScene(file, scene.id);
  if (!items.length && !note) return null;
  return (
    <section className="scene-suggestions" aria-label="Suggestions from Claude">
      {items.map((item) => (
        <SuggestionCard key={item.id} item={item} sceneBody={scene.body} inScene />
      ))}
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
