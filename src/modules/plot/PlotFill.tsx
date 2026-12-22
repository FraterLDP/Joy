import { useEffect, useMemo } from "react";
import { chunkLabel, estimateTokens } from "@/data/canonFill";
import type { PlotBoard, Plotline } from "@/data/plot";
import { acceptPlotProposal, lineNamed, withoutExisting, type PlotProposal } from "@/data/plotFill";
import { usePlotFill } from "@/state/plotFill";
import { recordHere } from "@/state/aiRecord";
import { useProject } from "@/state/project";

/** Plot desk, Pioneer only: read a book's chapters and draft cards for the writer to accept. */
export function PlotFillButton({ bookId, plotlines }: { bookId: string; plotlines: Plotline[] }) {
  const phase = usePlotFill((state) => state.phase);
  const planAi = usePlotFill((state) => state.planAi);
  return (
    <button
      className="ghost"
      type="button"
      disabled={phase === "running"}
      onClick={() => void planAi(bookId, plotlines)}
    >
      Draft cards from chapters
    </button>
  );
}

export function PlotFillPanel({
  board,
  bookTitle,
  onSave,
}: {
  board: PlotBoard;
  bookTitle: string;
  onSave: (board: PlotBoard) => Promise<void>;
}) {
  const opened = useProject((state) => state.opened);
  const fill = usePlotFill();
  const path = opened?.path ?? null;
  useEffect(() => {
    if (!path) return;
    const state = usePlotFill.getState();
    if (state.forPath !== path) state.reset(path);
    void state.load(path);
  }, [path]);
  const shown = useMemo(() => withoutExisting(fill.proposals, board), [fill.proposals, board]);
  const groups = useMemo(() => {
    const byChapter = new Map<string, { title: string; items: PlotProposal[] }>();
    for (const proposal of shown) {
      const group = byChapter.get(proposal.chapterId) ?? {
        title: proposal.chapterTitle,
        items: [],
      };
      group.items.push(proposal);
      byChapter.set(proposal.chapterId, group);
    }
    return [...byChapter.entries()];
  }, [shown]);

  if (!opened) return null;
  const running = fill.phase === "running";
  const ids = () => ({ card: crypto.randomUUID(), line: crypto.randomUUID() });

  async function accept(proposals: PlotProposal[]) {
    let next = board;
    for (const proposal of proposals) next = acceptPlotProposal(next, proposal, null, ids());
    await onSave(next);
    recordHere({
      kind: "accepted",
      what: "plot-card",
      changes: proposals.length,
      added: 0,
      removed: 0,
      sentences: 0,
    });
    fill.remove(proposals.map((proposal) => proposal.key));
  }

  const busy =
    running ||
    fill.message ||
    fill.problems.length > 0 ||
    shown.length > 0 ||
    fill.phase === "done" ||
    fill.plan;
  if (!busy) return null;

  return (
    <section className="plot-fill" aria-label="Draft cards from chapters">
      <header className="fill-group-head">
        <h2>Drafted cards{bookTitle ? ` for ${bookTitle}` : ""}</h2>
        {shown.length > 0 && !running ? (
          <div className="actions">
            <button className="ghost" type="button" onClick={() => void accept(shown)}>
              Accept all {shown.length}
            </button>
            <button className="texty" type="button" onClick={() => fill.clear()}>
              Clear list
            </button>
          </div>
        ) : null}
      </header>
      <p className="quiet">
        Reads the book one chapter at a time and suggests plot cards. Nothing goes on the board
        until you accept it, and the manuscript is never changed.
      </p>
      {running ? (
        <div className="fill-progress" role="status" aria-live="polite">
          <progress max={fill.progress.total} value={fill.progress.done} />
          <span>
            Reading {fill.progress.label} · {fill.progress.done} of {fill.progress.total}
          </span>
          <button className="ghost" type="button" onClick={() => fill.stop()}>
            Stop
          </button>
        </div>
      ) : null}
      {fill.message ? (
        <p className={fill.phase === "failed" ? "banner" : "quiet"} role="status">
          {fill.message}
        </p>
      ) : null}
      {fill.problems.length > 0 ? (
        <details className="fill-problems">
          <summary>
            {fill.problems.length} {fill.problems.length === 1 ? "part" : "parts"} came back
            unreadable and were skipped
          </summary>
          <ul>
            {fill.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {groups.length > 0 ? (
        <div className="fill-review" role="region" aria-label="Proposed plot cards">
          {groups.map(([chapterId, group]) => (
            <div key={chapterId} className="fill-group">
              <div className="fill-group-head">
                <h3>
                  {group.title} <span className="quiet">{group.items.length}</span>
                </h3>
              </div>
              <ul className="fill-list">
                {group.items.map((proposal) => (
                  <ProposalRow
                    key={proposal.key}
                    proposal={proposal}
                    board={board}
                    running={running}
                    onAccept={() => void accept([proposal])}
                    onReject={() => fill.remove([proposal.key])}
                    onChange={(next) => fill.update(proposal.key, next)}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : fill.phase === "done" ? (
        <p className="quiet">No new cards to review.</p>
      ) : null}
      {fill.plan && !running ? <PlotSendPreview /> : null}
    </section>
  );
}

function ProposalRow({
  proposal,
  board,
  running,
  onAccept,
  onReject,
  onChange,
}: {
  proposal: PlotProposal;
  board: PlotBoard;
  running: boolean;
  onAccept: () => void;
  onReject: () => void;
  onChange: (next: PlotProposal) => void;
}) {
  const known = lineNamed(board, proposal.plotline);
  return (
    <li className="fill-card plot-proposal">
      <div className="fill-card-head">
        <input
          aria-label="Card title"
          value={proposal.title}
          onChange={(event) => onChange({ ...proposal, title: event.target.value })}
        />
        <select
          aria-label={`Plot line for ${proposal.title}`}
          value={known?.name ?? proposal.plotline}
          onChange={(event) => onChange({ ...proposal, plotline: event.target.value })}
        >
          {board.plotlines.map((line) => (
            <option key={line.id} value={line.name}>
              {line.name}
            </option>
          ))}
          {known ? null : (
            <option value={proposal.plotline}>New plot line: {proposal.plotline}</option>
          )}
        </select>
      </div>
      <dl className="fill-fields">
        {proposal.pov ? (
          <div>
            <dt>Point of view</dt>
            <dd>{proposal.pov}</dd>
          </div>
        ) : null}
        {proposal.goal ? (
          <div>
            <dt>Goal</dt>
            <dd>{proposal.goal}</dd>
          </div>
        ) : null}
        {proposal.conflict ? (
          <div>
            <dt>Conflict</dt>
            <dd>{proposal.conflict}</dd>
          </div>
        ) : null}
        {proposal.tags.length ? (
          <div>
            <dt>Tags</dt>
            <dd>{proposal.tags.join(", ")}</dd>
          </div>
        ) : null}
      </dl>
      <div className="actions">
        <button className="primary" type="button" disabled={running} onClick={onAccept}>
          Accept
        </button>
        <button className="ghost" type="button" onClick={onReject}>
          Reject
        </button>
      </div>
    </li>
  );
}

function PlotSendPreview() {
  const plan = usePlotFill((state) => state.plan);
  const runAi = usePlotFill((state) => state.runAi);
  const cancel = usePlotFill((state) => state.cancelPlan);
  if (!plan) return null;
  const chars = plan.chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const perRequest = plan.question.length + plan.system.length;
  const tokens = estimateTokens(chars + perRequest * plan.chunks.length);
  const chapters = new Map<string, { title: string; parts: number; chars: number }>();
  for (const chunk of plan.chunks) {
    const current = chapters.get(chunk.chapterId) ?? {
      title: chunk.chapterTitle,
      parts: 0,
      chars: 0,
    };
    chapters.set(chunk.chapterId, {
      ...current,
      parts: current.parts + 1,
      chars: current.chars + chunk.text.length,
    });
  }
  const first = plan.chunks[0];
  const where =
    plan.host === "ollama"
      ? "Ollama on this computer"
      : plan.host === "lmstudio"
        ? "LM Studio on this computer"
        : plan.host === "anthropic"
          ? "Anthropic, under your key"
          : plan.host === "openai"
            ? "OpenAI, under your key"
            : plan.host === "gemini"
              ? "Google Gemini, under your key"
              : "no model host yet";
  return (
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="plot-preview-title">
      <div className="welcome-card fill-preview">
        <p className="kind">This will be sent</p>
        <h2 id="plot-preview-title">Draft plot cards</h2>
        <p>
          {plan.chunks.length} {plan.chunks.length === 1 ? "request" : "requests"}, one chapter at a
          time, to {where}
          {plan.model ? ` (${plan.model})` : ""}. About {tokens.toLocaleString()} tokens of text in
          all. You can stop at any point.
        </p>
        {plan.hidden > 0 ? (
          <p className="quiet">
            {plan.hidden} {plan.hidden === 1 ? "chapter is" : "chapters are"} left out because the
            model is not allowed to see {plan.hidden === 1 ? "it" : "them"}.
          </p>
        ) : null}
        <details>
          <summary>Chapters ({chapters.size})</summary>
          <ul className="recent fill-preview-list">
            {[...chapters.values()].map((chapter) => (
              <li key={chapter.title + chapter.chars}>
                {chapter.title}{" "}
                <span className="quiet">
                  {chapter.parts} {chapter.parts === 1 ? "part" : "parts"} ·{" "}
                  {estimateTokens(chapter.chars).toLocaleString()} tokens
                </span>
              </li>
            ))}
          </ul>
        </details>
        <details>
          <summary>Instructions sent with every part</summary>
          <pre className="snapshot-card">{`${plan.system}\n\n${plan.question}`}</pre>
        </details>
        {first ? (
          <details>
            <summary>First part: {chunkLabel(first)}</summary>
            <pre className="snapshot-card">
              {first.text.length > 4000 ? `${first.text.slice(0, 4000)}…` : first.text}
            </pre>
          </details>
        ) : null}
        <p className="quiet">
          Only the chapter text and the names of your plot lines are sent. No canon entries go with
          it.
        </p>
        <div className="actions">
          <button className="primary" type="button" onClick={() => void runAi()}>
            Send
          </button>
          <button className="ghost" type="button" onClick={() => cancel()}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
