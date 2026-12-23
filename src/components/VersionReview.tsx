import { useState, type ReactNode } from "react";
import type { ChapterPlan, PlacedComment, SceneUpdate } from "@/data/reconcile";
import { countWords } from "@/data/words";
import { plainWords } from "@/data/versionEdits";
import { useVersionImport } from "@/state/versionImport";
import { SceneEdits } from "./VersionEdits";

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

function applyLabel(chapters: number, notes: number): string {
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (!notes && !chapters) return "Apply the new order";
  if (!notes) return `Apply ${count(chapters, "change")}`;
  if (!chapters) return `Add ${count(notes, "margin note")}`;
  return `Apply ${count(chapters, "change")} and ${count(notes, "margin note")}`;
}

function readingText(body: string): string {
  return body
    .split(/\n\s*\n/)
    .map(plainWords)
    .join("\n\n");
}

/** The editor's comments, each kept as a margin note unless it is unticked. */
function Comments({ items }: { items: PlacedComment[] }) {
  const left = useVersionImport((state) => state.left);
  const leave = useVersionImport((state) => state.leave);
  if (!items.length) return null;
  return (
    <ul className="version-comments" aria-label="Comments">
      {items.map((item) => (
        <li key={item.id}>
          <label>
            <input
              type="checkbox"
              checked={!left[item.id]}
              onChange={() => leave([item.id], !left[item.id])}
            />
            <span>
              {item.quote ? <q>{item.quote}</q> : null}
              <span>
                {item.author ? <strong>{item.author}: </strong> : null}
                {item.text}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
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
  const comments = useVersionImport((state) => state.comments);
  const left = useVersionImport((state) => state.left);
  const editors = useVersionImport((state) => state.editors);
  const moved = useVersionImport((state) => state.moved);
  const reorder = useVersionImport((state) => state.reorder);
  const progress = useVersionImport((state) => state.progress);
  const { toggle, setAll, setReorder, apply, close } = useVersionImport.getState();
  if (!target) return null;
  const actionable = plans.filter((plan) => plan.status !== "same");
  const picked = actionable.filter((plan) => chosen[plan.key]).length;
  const commentsOf = (plan: ChapterPlan) =>
    comments.filter(
      (item) =>
        item.key === plan.key || plan.scenes.some((scene) => scene.sceneId === item.sceneId),
    );
  const lost = comments.filter((item) => !item.key && !item.sceneId);
  // A comment in a new chapter comes with that chapter, or not at all.
  const notes = comments.filter(
    (item) => !left[item.id] && (item.sceneId || (item.key && chosen[item.key])),
  ).length;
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
            {editors.length ? ` Changes tracked by ${editors.join(", ")}.` : ""}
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
              comments.length
                ? `${comments.length} ${comments.length === 1 ? "comment" : "comments"}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {moved ? (
            <label className="version-order">
              <input
                type="checkbox"
                checked={reorder}
                disabled={busy}
                onChange={(event) => setReorder(event.currentTarget.checked)}
              />
              <span>Put the chapters in the new file's order</span>
            </label>
          ) : null}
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
                {plan.status === "new" && !plan.body ? (
                  <p className="quiet version-note">
                    A heading with no text under it. Left out unless you tick it.
                  </p>
                ) : null}
                {plan.status === "changed" || (plan.status === "new" && plan.body) ? (
                  <Expand label={plan.status === "new" ? "Show text" : "Show changes"}>
                    {() =>
                      plan.status === "new" ? (
                        <div className="version-diff">{readingText(plan.body)}</div>
                      ) : (
                        <>
                          {plan.scenes
                            .filter((scene) => scene.changed)
                            .map((scene) => (
                              <SceneEdits
                                key={scene.sceneId}
                                scene={scene}
                                titled={plan.scenes.length > 1}
                                disabled={busy || !chosen[plan.key]}
                              />
                            ))}
                          {plan.body ? (
                            <div className="version-diff">{readingText(plan.body)}</div>
                          ) : null}
                        </>
                      )
                    }
                  </Expand>
                ) : null}
                <Comments items={commentsOf(plan)} />
              </li>
            ))}
          </ol>
          {lost.length ? (
            <div className="version-lost">
              <h3 className="version-scene">Comments whose place could not be found</h3>
              <ul>
                {lost.map((item) => (
                  <li key={item.id}>
                    {item.quote ? <q>{item.quote}</q> : null}{" "}
                    {item.author ? `${item.author}: ` : ""}
                    {item.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <footer className="version-actions">
            <button className="texty" type="button" onClick={() => setAll(true)} disabled={busy}>
              Tick all
            </button>
            <button className="texty" type="button" onClick={() => setAll(false)} disabled={busy}>
              Untick all
            </button>
            <span className="spacer" role="status">
              {busy && progress ? `${progress}. A whole book can take a few minutes.` : ""}
            </span>
            <button
              className="primary"
              type="button"
              onClick={() => void apply()}
              disabled={busy || (picked + notes === 0 && !(moved && reorder))}
            >
              {busy ? "Applying…" : applyLabel(picked, notes)}
            </button>
          </footer>
        </>
      ) : null}
      {plans.length > 0 && actionable.length === 0 && !comments.length && !moved && !done ? (
        <p>This file matches the book. There is nothing to change.</p>
      ) : null}
    </section>
  );
}
