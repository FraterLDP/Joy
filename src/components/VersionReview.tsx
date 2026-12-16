import { diffWords } from "diff";
import { useState, type ReactNode } from "react";
import type { ChapterPlan, SceneUpdate } from "@/data/reconcile";
import { countWords } from "@/data/words";
import { useVersionImport } from "@/state/versionImport";

function InlineDiff({ before, after }: { before: string; after: string }) {
  return (
    <div className="version-diff">
      {diffWords(before, after).map((part, index) => (
        <span
          key={index}
          className={part.added ? "diff-add" : part.removed ? "diff-del" : undefined}
        >
          {part.value}
        </span>
      ))}
    </div>
  );
}

/** A disclosure that only builds its content once opened: a book's diffs are not cheap. */
function Expand({ label, children }: { label: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{label}</summary>
      {open ? children() : null}
    </details>
  );
}

function wordChange(scenes: SceneUpdate[]): string {
  const delta = scenes.reduce(
    (sum, scene) => sum + countWords(scene.after) - countWords(scene.before),
    0,
  );
  if (delta === 0) return "same length";
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta).toLocaleString()} words`;
}

function statusText(plan: ChapterPlan): string {
  if (plan.status === "same") return "Unchanged";
  if (plan.status === "new") return `New · ${countWords(plan.body).toLocaleString()} words`;
  if (plan.status === "missing") return "Not in the new file";
  const scenes = plan.scenes.filter((scene) => scene.changed).length;
  const where = plan.scenes.length > 1 ? ` · ${scenes} of ${plan.scenes.length} scenes` : "";
  return `Changed · ${wordChange(plan.scenes)}${where}`;
}

function actionText(plan: ChapterPlan): string {
  if (plan.status === "new") return "Add";
  if (plan.status === "missing") return "Move to trash";
  return "Accept";
}

/** Reviews a file imported over a book or chapter, chapter by chapter, before anything changes. */
export function VersionReview() {
  const target = useVersionImport((state) => state.target);
  const fileName = useVersionImport((state) => state.fileName);
  const plans = useVersionImport((state) => state.plans);
  const chosen = useVersionImport((state) => state.chosen);
  const busy = useVersionImport((state) => state.busy);
  const error = useVersionImport((state) => state.error);
  const done = useVersionImport((state) => state.done);
  const { toggle, setAll, apply, close } = useVersionImport.getState();
  if (!target) return null;
  const actionable = plans.filter((plan) => plan.status !== "same");
  const picked = actionable.filter((plan) => chosen[plan.key]).length;
  const changed = plans.filter((plan) => plan.status === "changed").length;
  const added = plans.filter((plan) => plan.status === "new").length;
  const missing = plans.filter((plan) => plan.status === "missing").length;
  const same = plans.filter((plan) => plan.status === "same").length;

  return (
    <section className="version-review" aria-label="Review the new version">
      <header className="compare-head">
        <div>
          <h2>New version of {target.title}</h2>
          <p className="quiet">
            From {fileName}. Nothing changes until you apply. The old text of every scene you accept
            is kept as a snapshot.
          </p>
        </div>
        <button className="ghost" type="button" onClick={close} disabled={busy}>
          {done ? "Back to the page" : "Cancel"}
        </button>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      {done ? <p role="status">{done}</p> : null}
      {busy && !plans.length ? <p className="quiet">Reading {fileName}…</p> : null}
      {plans.length && !done ? (
        <>
          <p className="version-counts">
            {[
              changed ? `${changed} changed` : "",
              added ? `${added} new` : "",
              missing ? `${missing} not in the new file` : "",
              same ? `${same} unchanged` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <ol className="version-list">
            {plans.map((plan) => (
              <li key={plan.key} className={`version-chapter status-${plan.status}`}>
                <div className="version-row">
                  {plan.status === "same" ? (
                    <span className="version-check" aria-hidden="true" />
                  ) : (
                    <label className="version-check">
                      <input
                        type="checkbox"
                        checked={Boolean(chosen[plan.key])}
                        onChange={() => toggle(plan.key)}
                        aria-label={`${actionText(plan)} ${plan.title}`}
                      />
                    </label>
                  )}
                  <div className="version-title">
                    <strong>{plan.title}</strong>
                    {plan.newTitle ? (
                      <span className="quiet"> → renamed “{plan.newTitle}”</span>
                    ) : null}
                    <span className="version-status">{statusText(plan)}</span>
                  </div>
                </div>
                {plan.status === "missing" ? (
                  <p className="quiet version-note">
                    Kept unless you tick it. Ticked, it goes to the trash, where Settings can
                    restore it.
                  </p>
                ) : null}
                {plan.status === "changed" || plan.status === "new" ? (
                  <Expand label={plan.status === "new" ? "Show text" : "Show changes"}>
                    {() =>
                      plan.status === "new" ? (
                        <div className="version-diff">{plan.body}</div>
                      ) : (
                        <>
                          {plan.scenes
                            .filter((scene) => scene.changed)
                            .map((scene) => (
                              <div key={scene.sceneId}>
                                {plan.scenes.length > 1 ? (
                                  <h3 className="version-scene">{scene.title}</h3>
                                ) : null}
                                {scene.after ? null : (
                                  <p className="quiet">This scene is empty in the new file.</p>
                                )}
                                <InlineDiff before={scene.before} after={scene.after} />
                              </div>
                            ))}
                          {plan.body ? <div className="version-diff">{plan.body}</div> : null}
                        </>
                      )
                    }
                  </Expand>
                ) : null}
              </li>
            ))}
          </ol>
          <footer className="version-actions">
            <button className="texty" type="button" onClick={() => setAll(true)} disabled={busy}>
              Tick all
            </button>
            <button className="texty" type="button" onClick={() => setAll(false)} disabled={busy}>
              Untick all
            </button>
            <span className="spacer" />
            <button
              className="primary"
              type="button"
              onClick={() => void apply()}
              disabled={busy || picked === 0}
            >
              {busy ? "Applying…" : picked === 1 ? "Apply 1 change" : `Apply ${picked} changes`}
            </button>
          </footer>
        </>
      ) : null}
      {plans.length > 0 && actionable.length === 0 && !done ? (
        <p>This file matches the book. There is nothing to change.</p>
      ) : null}
    </section>
  );
}
