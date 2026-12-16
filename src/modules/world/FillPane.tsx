import { useEffect, useMemo, useState } from "react";
import { aiAvailable } from "@joy/ai";
import { changesFor, chunkLabel, estimateTokens, retype, type Proposal } from "@/data/canonFill";
import { templatesFor } from "@/data/templates";
import { useCanonFill } from "@/state/canonFill";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

const ALL = "__all__";

/** World desk, Fill from book: read the chapters already in the project and propose canon cards. */
export function FillPane() {
  const opened = useProject((state) => state.opened);
  const fill = useCanonFill();
  const entries = useWorld((state) => state.bundle.entries);
  const templates = useWorld((state) => state.bundle.templates);
  const [book, setBook] = useState<string>(ALL);
  const path = opened?.path ?? null;
  useEffect(() => {
    if (!path) return;
    const state = useCanonFill.getState();
    if (state.forPath !== path) state.reset(path);
    void state.load(path);
  }, [path]);

  const allTemplates = templatesFor(templates);
  const typeName = (slug: string) =>
    allTemplates.find((template) => template.slug === slug)?.name ?? slug;
  const groups = useMemo(() => {
    const byType = new Map<string, Proposal[]>();
    for (const proposal of fill.proposals) {
      byType.set(proposal.entryType, [...(byType.get(proposal.entryType) ?? []), proposal]);
    }
    return [...byType.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [fill.proposals]);

  if (!opened) return null;
  const books = opened.nodes.filter((node) => node.kind === "book");
  const ai = opened.manifest.ai;
  const showAi = aiAvailable();
  const running = fill.phase === "running";
  const bookId = book === ALL ? null : book;

  return (
    <div className="fill-pane">
      <section className="fill-head">
        <h2>Fill from book</h2>
        <p className="quiet">
          Reads the chapters already in this project. Nothing is added to the canon until you accept
          it, and the manuscript is never changed.
        </p>
        <div className="fill-controls">
          <label className="field">
            <span>Book</span>
            <select
              aria-label="Book to read"
              value={book}
              disabled={running}
              onChange={(event) => setBook(event.target.value)}
            >
              <option value={ALL}>Every book</option>
              {books.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <div className="actions">
            {showAi ? (
              <button
                className="primary"
                type="button"
                disabled={running}
                onClick={() => void fill.planAi(bookId)}
              >
                Fill cards with AI
              </button>
            ) : null}
            <button
              className={showAi ? "ghost" : "primary"}
              type="button"
              disabled={running || fill.phase === "scanning"}
              onClick={() => void fill.scanNames(bookId)}
            >
              {showAi ? "Find names only" : "Scan chapters for names"}
            </button>
            {fill.proposals.length > 0 && !running ? (
              <button className="texty" type="button" onClick={() => fill.clear()}>
                Clear list
              </button>
            ) : null}
          </div>
        </div>
        {showAi && ai && (ai.sanctuary || ai.privacy === "off" || !ai.model) ? (
          <p className="quiet">
            {ai.sanctuary
              ? "Sanctuary seals this project, so AI fill is off. Find names still works."
              : ai.privacy === "off"
                ? "AI is off for this project. Turn on Vault or Connected in Settings, under AI."
                : "Choose a model in Settings, under AI, before filling cards."}
          </p>
        ) : null}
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
        {fill.phase === "scanning" ? <p role="status">Reading the chapters…</p> : null}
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
      </section>

      {groups.length > 0 ? (
        <section className="fill-review" aria-label="Proposed cards">
          {groups.map(([entryType, items]) => (
            <div key={entryType} className="fill-group">
              <div className="fill-group-head">
                <h3>
                  {typeName(entryType)} <span className="quiet">{items.length}</span>
                </h3>
                <button
                  className="ghost"
                  type="button"
                  disabled={running}
                  onClick={() => void fill.acceptType(entryType)}
                >
                  Accept all {items.length}
                </button>
              </div>
              <ul className="fill-list">
                {items.map((proposal) => (
                  <ProposalCard key={proposal.key} proposal={proposal} running={running} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : fill.phase === "done" ? (
        <p className="quiet fill-empty">No new cards to review.</p>
      ) : null}

      <SuggestedBonds />
      <SetAside />
      {fill.plan && !running ? <SendPreview /> : null}
      {entries.length === 0 && groups.length === 0 && fill.phase === "idle" ? (
        <p className="quiet fill-empty">
          Your canon is empty. Pick a book and run a fill to start it.
        </p>
      ) : null}
    </div>
  );
}

function ProposalCard({ proposal, running }: { proposal: Proposal; running: boolean }) {
  const fill = useCanonFill();
  const entries = useWorld((state) => state.bundle.entries);
  const templates = useWorld((state) => state.bundle.templates);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(proposal);
  const [target, setTarget] = useState("");
  const allTemplates = templatesFor(templates);
  const existing = entries.find((entry) => entry.id === proposal.existingId) ?? null;
  const filled = proposal.fields.filter((field) => field.value);

  if (editing) {
    return (
      <li className="fill-card editing">
        <form
          className="card-editor"
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim()) return;
            setEditing(false);
            void fill.accept({ ...draft, name: draft.name.trim() });
          }}
        >
          <label className="field">
            <span>Name</span>
            <input
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Type</span>
            <select
              value={draft.entryType}
              onChange={(event) => setDraft(retype(draft, event.target.value, templates))}
            >
              {allTemplates.map((template) => (
                <option key={template.slug} value={template.slug}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Other names, separated by commas</span>
            <input
              value={draft.aliases.join(", ")}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  aliases: event.target.value
                    .split(",")
                    .map((alias) => alias.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          {draft.fields.map((field, index) => (
            <label className="field" key={field.key}>
              <span>{field.label}</span>
              <input
                value={field.value}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    fields: draft.fields.map((item, at) =>
                      at === index ? { ...item, value: event.target.value } : item,
                    ),
                  })
                }
              />
            </label>
          ))}
          <label className="field">
            <span>Summary</span>
            <textarea
              rows={3}
              value={draft.summary}
              onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
            />
          </label>
          <div className="actions">
            <button className="primary" type="submit">
              {existing ? `Update ${existing.title}` : "Accept"}
            </button>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                setDraft(proposal);
                setEditing(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="fill-card">
      <div className="fill-card-head">
        <strong>{proposal.name}</strong>
        <select
          aria-label={`Type for ${proposal.name}`}
          value={proposal.entryType}
          disabled={running}
          onChange={(event) =>
            fill.update(proposal.key, retype(proposal, event.target.value, templates))
          }
        >
          {allTemplates.map((template) => (
            <option key={template.slug} value={template.slug}>
              {template.name}
            </option>
          ))}
        </select>
        {existing ? (
          <span className="chip">
            Updates {existing.title}
            {changesFor(existing, proposal).length
              ? `: ${changesFor(existing, proposal).join(", ")}`
              : ": nothing new"}
          </span>
        ) : (
          <span className="chip new">New</span>
        )}
      </div>
      {proposal.aliases.length ? (
        <p className="quiet">Also called {proposal.aliases.join(", ")}</p>
      ) : null}
      {proposal.summary ? <p>{proposal.summary}</p> : null}
      {filled.length ? (
        <dl className="fill-fields">
          {filled.map((field) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd>
                {field.value}
                {field.sources.length ? (
                  <span className="quiet"> · from {field.sources.join(", ")}</span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {proposal.sample ? <p className="quiet fill-sample">“{proposal.sample}”</p> : null}
      <p className="quiet">
        {proposal.count} {proposal.count === 1 ? "mention" : "mentions"}
        {proposal.sources.length
          ? ` · first in ${proposal.sources[0]}${
              proposal.sources[proposal.sources.length - 1] !== proposal.sources[0]
                ? `, last in ${proposal.sources[proposal.sources.length - 1]}`
                : ""
            }`
          : ""}
      </p>
      <div className="actions">
        <button
          className="ghost"
          type="button"
          disabled={running}
          onClick={() => void fill.accept(proposal)}
        >
          {existing ? "Update" : "Accept"}
        </button>
        <button
          className="ghost"
          type="button"
          disabled={running}
          onClick={() => {
            setDraft(proposal);
            setEditing(true);
          }}
        >
          Edit
        </button>
        {entries.length > 0 ? (
          <span className="fill-merge">
            <select
              aria-label={`Merge ${proposal.name} into`}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            >
              <option value="">Merge into…</option>
              {[...entries]
                .sort((a, b) => a.title.localeCompare(b.title))
                .map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.title}
                  </option>
                ))}
            </select>
            <button
              className="ghost"
              type="button"
              disabled={!target || running}
              onClick={() => void fill.mergeInto(proposal, target)}
            >
              Merge
            </button>
          </span>
        ) : null}
        <button className="texty" type="button" onClick={() => void fill.reject(proposal)}>
          Reject
        </button>
      </div>
    </li>
  );
}

function SuggestedBonds() {
  const links = useCanonFill((state) => state.links);
  const acceptLink = useCanonFill((state) => state.acceptLink);
  const rejectLink = useCanonFill((state) => state.rejectLink);
  if (links.length === 0) return null;
  return (
    <section>
      <p className="kind">Appear together</p>
      <ul className="recent">
        {links.map((link) => (
          <li key={`${link.left}-${link.right}`}>
            <strong>
              {link.left} and {link.right}
            </strong>
            <span className="quiet">
              {" "}
              {link.count} {link.count === 1 ? "scene" : "scenes"}
              {link.sample ? ` · ${link.sample}` : ""}
            </span>
            <div className="actions">
              <button className="ghost" type="button" onClick={() => void acceptLink(link)}>
                Accept
              </button>
              <button className="texty" type="button" onClick={() => void rejectLink(link)}>
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SetAside() {
  const dismissed = useCanonFill((state) => state.dismissed);
  const restore = useCanonFill((state) => state.restore);
  const addStop = useCanonFill((state) => state.addStop);
  const [word, setWord] = useState("");
  return (
    <details className="fill-aside">
      <summary>
        Set-aside names <span className="quiet">{dismissed.length}</span>
      </summary>
      <p className="quiet">
        Names you rejected here or in Import, and words you add. They are left out of every scan
        until you restore them. Hope, God, and Sunday are already left out.
      </p>
      <form
        className="field"
        onSubmit={(event) => {
          event.preventDefault();
          const next = word.trim();
          if (!next) return;
          setWord("");
          void addStop(next);
        }}
      >
        <span>Leave this word out</span>
        <div className="actions">
          <input
            aria-label="Word to set aside"
            value={word}
            onChange={(event) => setWord(event.target.value)}
          />
          <button className="ghost" type="submit">
            Add
          </button>
        </div>
      </form>
      <ul className="recent">
        {[...dismissed].sort().map((name) => (
          <li key={name}>
            <span>{name}</span>
            <button className="ghost" type="button" onClick={() => void restore([name])}>
              Restore
            </button>
          </li>
        ))}
      </ul>
      <button className="texty" type="button" onClick={() => void restore(dismissed)}>
        Restore all
      </button>
    </details>
  );
}

function SendPreview() {
  const plan = useCanonFill((state) => state.plan);
  const runAi = useCanonFill((state) => state.runAi);
  const cancel = useCanonFill((state) => state.cancelPlan);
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
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="fill-preview-title">
      <div className="welcome-card fill-preview">
        <p className="kind">This will be sent</p>
        <h2 id="fill-preview-title">Fill canon cards</h2>
        <p>
          {plan.chunks.length} {plan.chunks.length === 1 ? "request" : "requests"}, one at a time,
          to {where}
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
          Secret entries are not sent. Only the names of other canon entries go with the text.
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
