import { useEffect, useRef, useState } from "react";
import { chunkLabel, estimateTokens } from "@/data/canonFill";
import type { NodeMeta, OpenedProject, SceneContent } from "@/data/types";
import type { ChatTarget } from "./chatTargets";
import {
  SUMMARY_QUESTION,
  SUMMARY_SYSTEM,
  summaryStatus,
  useSummaries,
  type SummaryPlan,
  type SummaryStatus,
} from "./summaries";

const chapters = (value: number) => `${value} ${value === 1 ? "chapter" : "chapters"}`;

/** What the model knows of the chapters it is not given in full, and the button that improves it. */
export function ChapterSummaries({
  project,
  scene,
  scenes,
  scopeKey,
  target,
  disabled,
}: {
  project: OpenedProject;
  scene: SceneContent | null;
  scenes: NodeMeta[];
  /** Changes when the chapters in scope do. */
  scopeKey: string;
  target: ChatTarget | undefined;
  disabled: boolean;
}) {
  const state = useSummaries();
  const [status, setStatus] = useState<SummaryStatus | null>(null);
  const here = state.path === project.path;
  const busy = state.phase !== "idle";

  useEffect(() => {
    const controller = new AbortController();
    summaryStatus(project, scene, scenes, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) setStatus(next);
      },
      () => undefined,
    );
    return () => controller.abort();
    // Every chapter is read for this, so it is not done again for each edit to the open scene.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.path, scopeKey, scene?.id, state.saved]);

  if (!status?.total) return null;
  const due = status.missing + status.outdated;
  const start = (all: boolean) => {
    if (target) void state.prepare({ project, live: scene, scenes, target, all });
  };

  return (
    <div className="chat-summaries">
      {here && state.phase === "running" ? (
        <div className="actions">
          <span role="status">
            Summarizing {state.progress?.label} ({(state.progress?.done ?? 0) + 1} of{" "}
            {state.progress?.total})
          </span>
          <button className="ghost" type="button" onClick={state.stop}>
            Stop summaries
          </button>
        </div>
      ) : (
        <>
          <p className="quiet">
            {status.missing
              ? `The model sees only the opening, middle, and end of ${chapters(status.missing)}. A summary tells it what happens in between.`
              : status.outdated
                ? `${chapters(status.outdated)} changed after the summary was written.`
                : "Every chapter in scope has a summary."}
          </p>
          <button
            className={due ? "ghost" : "texty"}
            type="button"
            disabled={disabled || busy || !target}
            onClick={() => start(!due)}
          >
            {here && state.phase === "reading"
              ? "Reading chapters…"
              : due
                ? status.missing === due
                  ? `Write summaries (${due})`
                  : `Update summaries (${due})`
                : "Write them all again"}
          </button>
        </>
      )}
      {here && state.message ? <p role="status">{state.message}</p> : null}
      {here && state.problems.length ? (
        <ul className="quiet">
          {state.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {here && state.phase === "preview" && state.plan ? (
        <SummaryPreview plan={state.plan} />
      ) : null}
    </div>
  );
}

function SummaryPreview({ plan }: { plan: SummaryPlan }) {
  const run = useSummaries((state) => state.run);
  const stop = useSummaries((state) => state.stop);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    cancel.current?.focus();
    return () => element?.close();
  }, []);
  const chars = plan.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const first = plan.chunks[0];

  return (
    <dialog
      ref={dialog}
      className="chat-modal"
      aria-label="Summary preview"
      onCancel={(event) => {
        event.preventDefault();
        stop();
      }}
    >
      <div className="welcome-card chat-preview summary-preview">
        <h2>This will be sent</h2>
        <p>
          The full text of {chapters(plan.chapters.length)} to {plan.target.label}, in{" "}
          {plan.chunks.length} {plan.chunks.length === 1 ? "request" : "requests"}. About{" "}
          {estimateTokens(chars).toLocaleString()} tokens in all. You can stop at any point.
        </p>
        <details>
          <summary>Chapters ({plan.chapters.length})</summary>
          <ul className="recent">
            {plan.chapters.map((chapter) => (
              <li key={chapter.id}>{chapter.title}</li>
            ))}
          </ul>
        </details>
        <details>
          <summary>Instructions sent with every part</summary>
          <pre className="snapshot-card">{`${SUMMARY_SYSTEM}\n\n${SUMMARY_QUESTION}`}</pre>
        </details>
        {first ? (
          <details>
            <summary>First part: {chunkLabel(first)}</summary>
            <pre className="snapshot-card">{first.text}</pre>
          </details>
        ) : null}
        <p className="quiet">
          The summaries are saved in the project folder. The book itself is not changed. Joy writes
          a summary only when you ask for it.
        </p>
        <div className="actions">
          <button className="primary" type="button" onClick={() => void run()}>
            Send
          </button>
          <button ref={cancel} className="ghost" type="button" onClick={stop}>
            Cancel
          </button>
        </div>
      </div>
    </dialog>
  );
}
