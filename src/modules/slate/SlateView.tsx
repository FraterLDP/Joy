import { useEffect, useMemo, useRef, useState } from "react";
import { useAiOn } from "@/state/aiOn";
import { IconPlus } from "@/components/Icons";
import { TopBar } from "@/components/TopBar";
import { estimateTokens } from "@/data/canonFill";
import {
  IDEA_KINDS,
  insertMarker,
  kindLabel,
  liveStars,
  searchIdeas,
  searchSessions,
  splitIdeas,
  type IdeaFilter,
  type IdeaKind,
  type SlateIdea,
  type SlateSession,
} from "@/data/slate";
import { useSlate } from "@/state/slate";
import { IdeaSend } from "./IdeaSend";
import "./slate.css";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

function shortDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function SlateView() {
  const sessions = useSlate((state) => state.sessions);
  const bank = useSlate((state) => state.bank);
  const activeId = useSlate((state) => state.activeId);
  const view = useSlate((state) => state.view);
  const error = useSlate((state) => state.error);
  const note = useSlate((state) => state.note);
  const setView = useSlate((state) => state.setView);
  const open = useSlate((state) => state.open);
  const start = useSlate((state) => state.start);
  const flush = useSlate((state) => state.flush);
  const plan = useSlate((state) => state.plan);
  const [query, setQuery] = useState("");

  // Write anything still waiting when the writer leaves the desk.
  useEffect(() => () => void flush(), [flush]);

  const hits = useMemo(() => searchSessions(sessions, query), [sessions, query]);
  const active = sessions.find((item) => item.id === activeId) ?? null;
  const openIdeas = bank.ideas.filter((idea) => idea.placed.length === 0).length;

  return (
    <section className="slate-desk view">
      <TopBar>
        <span className="topbar-title">Blank Slate</span>
        <div className="segmented" role="group" aria-label="Blank Slate view">
          <button
            type="button"
            aria-pressed={view === "session"}
            onClick={() => setView("session")}
          >
            Sessions
          </button>
          <button type="button" aria-pressed={view === "bank"} onClick={() => setView("bank")}>
            Idea bank{openIdeas ? ` (${openIdeas})` : ""}
          </button>
        </div>
        <span className="spacer" />
        <button className="primary" type="button" onClick={() => start()}>
          <IconPlus />
          New session
        </button>
      </TopBar>

      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}

      {view === "bank" ? (
        <IdeaBankView />
      ) : (
        <div className="slate-layout">
          <aside className="slate-list" aria-label="Blank Slate sessions">
            <input
              className="slate-search"
              type="search"
              aria-label="Search sessions"
              placeholder="Search sessions for ideas and good bits"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="slate-items">
              {hits.length === 0 ? (
                <p className="quiet">
                  {sessions.length === 0
                    ? "Every session you write here is kept, dated and searchable."
                    : "No sessions match that search."}
                </p>
              ) : (
                hits.map(({ session, snippet }) => (
                  <button
                    key={session.id}
                    type="button"
                    className="slate-row"
                    aria-current={session.id === activeId ? "true" : undefined}
                    onClick={() => open(session.id)}
                  >
                    <span className="slate-row-title">{session.title}</span>
                    <span className="slate-row-meta">
                      {session.words.toLocaleString()} {session.words === 1 ? "word" : "words"}
                      {session.stars.length ? ` · ${session.stars.length} ★` : ""}
                    </span>
                    {snippet ? <span className="slate-row-snippet">{snippet}</span> : null}
                  </button>
                ))
              )}
            </div>
          </aside>
          <div className="slate-detail">
            {note ? (
              <p className="quiet slate-note" role="status">
                {note}
              </p>
            ) : null}
            {active ? (
              <SessionPage key={active.id} session={active} />
            ) : (
              <div className="slate-empty">
                <h2>A blank slate</h2>
                <p>
                  Warm up here before the manuscript. Write freely, start a new idea whenever one
                  shows up, and keep every session. Nothing here touches your books until you send
                  it.
                </p>
                <button className="primary" type="button" onClick={() => start()}>
                  Start writing
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {plan ? <PullPreview /> : null}
    </section>
  );
}

const SPRINT_CHOICES = [5, 10, 15, 25];

function SessionPage({ session }: { session: SlateSession }) {
  const aiOn = useAiOn();
  const edit = useSlate((state) => state.edit);
  const rename = useSlate((state) => state.rename);
  const star = useSlate((state) => state.star);
  const unstar = useSlate((state) => state.unstar);
  const recordSprint = useSlate((state) => state.recordSprint);
  const removeSession = useSlate((state) => state.removeSession);
  const bankIdea = useSlate((state) => state.bankIdea);
  const planPull = useSlate((state) => state.planPull);
  const stopPull = useSlate((state) => state.stopPull);
  const pull = useSlate((state) => state.pull);
  const saving = useSlate((state) => !!state.pending[session.id]);
  const area = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(session.title);
  const [selection, setSelection] = useState("");
  const [minutes, setMinutes] = useState(10);
  const [sprint, setSprint] = useState<{
    started: string;
    ends: number;
    words: number;
    minutes: number;
  } | null>(null);
  const [left, setLeft] = useState(0);
  const [sprintNote, setSprintNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const pieces = useMemo(() => splitIdeas(session.body), [session.body]);
  const stars = useMemo(() => liveStars(session), [session]);
  const wordsNow = useRef(session.words);
  useEffect(() => {
    wordsNow.current = session.words;
  }, [session.words]);

  useEffect(() => {
    area.current?.focus();
  }, []);

  useEffect(() => {
    if (!sprint) return;
    const tick = () => {
      const remaining = Math.max(0, sprint.ends - Date.now());
      setLeft(remaining);
      if (remaining === 0) {
        const written = Math.max(0, wordsNow.current - sprint.words);
        recordSprint(session.id, {
          started: sprint.started,
          minutes: sprint.minutes,
          words: written,
        });
        setSprintNote(
          `Sprint done: ${written.toLocaleString()} ${written === 1 ? "word" : "words"} in ${sprint.minutes} minutes.`,
        );
        setSprint(null);
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [sprint, recordSprint, session.id]);

  function newIdea() {
    const box = area.current;
    const at = box ? box.selectionStart : session.body.length;
    const next = insertMarker(session.body, at);
    edit(session.id, next.body);
    requestAnimationFrame(() => {
      if (!area.current) return;
      area.current.focus();
      area.current.setSelectionRange(next.caret, next.caret);
    });
  }

  function readSelection() {
    const box = area.current;
    if (!box) return;
    setSelection(box.value.slice(box.selectionStart, box.selectionEnd).trim());
  }

  const clock = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
  const pulling = pull.phase === "running";

  return (
    <div className="slate-page">
      <input
        className="title-input"
        aria-label="Session title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={() => {
          if (!title.trim()) setTitle(session.title);
          else rename(session.id, title);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") area.current?.focus();
        }}
      />
      <div className="slate-bar">
        <span aria-live="polite" className="slate-count">
          {session.words.toLocaleString()} {session.words === 1 ? "word" : "words"}
        </span>
        <span className="quiet">{saving ? "Saving…" : session.body.trim() ? "Saved" : ""}</span>
        <span className="spacer" />
        {sprint ? (
          <span className="slate-sprint" role="timer" aria-label="Sprint time left">
            {clock}
            <button className="texty" type="button" onClick={() => setSprint(null)}>
              Stop
            </button>
          </span>
        ) : (
          <span className="slate-sprint">
            <select
              aria-label="Sprint length"
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
            >
              {SPRINT_CHOICES.map((choice) => (
                <option key={choice} value={choice}>
                  {choice} min
                </option>
              ))}
            </select>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                setSprintNote("");
                setSprint({
                  started: new Date().toISOString(),
                  ends: Date.now() + minutes * 60_000,
                  words: session.words,
                  minutes,
                });
                area.current?.focus();
              }}
            >
              Start sprint
            </button>
          </span>
        )}
        <button className="ghost" type="button" title={`New idea (${MOD} Enter)`} onClick={newIdea}>
          New idea
        </button>
        <button
          className="ghost"
          type="button"
          disabled={!selection}
          title="Star the selected passage as a good bit"
          // Keep the text selected while the button is pressed.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            star(session.id, selection);
            setSelection("");
          }}
        >
          ★ Star selection
        </button>
        {aiOn ? (
          pulling ? (
            <button className="ghost" type="button" onClick={() => stopPull()}>
              Stop ({pull.done}/{pull.total})
            </button>
          ) : (
            <button
              className="ghost"
              type="button"
              disabled={!session.body.trim()}
              title="Ask AI to split this session into ideas for the idea bank"
              onClick={() => void planPull(session.id)}
            >
              Pull it apart
            </button>
          )
        ) : null}
      </div>
      {sprintNote ? (
        <p className="quiet" role="status">
          {sprintNote}
        </p>
      ) : null}
      {pull.message ? (
        <p className="quiet" role="status">
          {pull.message}
        </p>
      ) : null}
      <textarea
        ref={area}
        className="slate-editor"
        aria-label="Free writing"
        spellCheck
        placeholder={`Start typing. Nothing here is judged. ${MOD} Enter starts a new idea.`}
        value={session.body}
        onChange={(event) => edit(session.id, event.target.value)}
        onSelect={readSelection}
        onKeyUp={readSelection}
        onMouseUp={readSelection}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            newIdea();
          }
        }}
      />

      {pieces.length > 0 || stars.length > 0 ? (
        <div className="slate-harvest">
          {pieces.length > 0 ? (
            <section>
              <h3>
                {pieces.length === 1
                  ? "1 idea in this session"
                  : `${pieces.length} ideas in this session`}
              </h3>
              <ul>
                {pieces.map((piece, index) => (
                  <li key={`${index}-${piece.slice(0, 24)}`}>
                    <span className="slate-piece">{piece}</span>
                    <button
                      className="texty"
                      type="button"
                      onClick={() =>
                        void bankIdea({ body: piece, sessionId: session.id, source: "manual" })
                      }
                    >
                      Bank it
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {stars.length > 0 ? (
            <section>
              <h3>Starred</h3>
              <ul>
                {stars.map((item) => (
                  <li key={item.id}>
                    <span className="slate-piece">★ {item.quote}</span>
                    <span className="slate-piece-actions">
                      <button
                        className="texty"
                        type="button"
                        onClick={() =>
                          void bankIdea({
                            kind: "line",
                            body: item.quote,
                            sessionId: session.id,
                            source: "star",
                          })
                        }
                      >
                        Bank it
                      </button>
                      <button
                        className="texty"
                        type="button"
                        onClick={() => unstar(session.id, item.id)}
                      >
                        Unstar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      <div className="slate-foot">
        {session.sprints.length ? (
          <span className="quiet">
            {session.sprints.length} {session.sprints.length === 1 ? "sprint" : "sprints"},{" "}
            {session.sprints.reduce((sum, item) => sum + item.words, 0).toLocaleString()} words
          </span>
        ) : null}
        <span className="quiet">Started {shortDate(session.created)}</span>
        <span className="spacer" />
        {confirmDelete ? (
          <span className="slate-confirm">
            Delete this session for good?
            <button
              className="ghost danger"
              type="button"
              onClick={() => void removeSession(session.id)}
            >
              Delete
            </button>
            <button className="texty" type="button" onClick={() => setConfirmDelete(false)}>
              Keep it
            </button>
          </span>
        ) : (
          <button className="texty" type="button" onClick={() => setConfirmDelete(true)}>
            Delete session
          </button>
        )}
      </div>
    </div>
  );
}

function IdeaBankView() {
  const bank = useSlate((state) => state.bank);
  const sessions = useSlate((state) => state.sessions);
  const note = useSlate((state) => state.note);
  const bankIdea = useSlate((state) => state.bankIdea);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<IdeaFilter>("open");
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<IdeaKind>("scene");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const ideas = useMemo(() => searchIdeas(bank.ideas, query, filter), [bank.ideas, query, filter]);
  const titles = useMemo(() => new Map(sessions.map((item) => [item.id, item.title])), [sessions]);

  return (
    <div className="slate-bank">
      <div className="slate-bank-bar">
        <input
          className="slate-search"
          type="search"
          aria-label="Search ideas"
          placeholder="Search the idea bank"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="segmented" role="group" aria-label="Which ideas">
          {(
            [
              ["open", "Not placed"],
              ["placed", "Sent"],
              ["all", "All"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="ghost" type="button" onClick={() => setAdding(true)}>
          <IconPlus />
          Add idea
        </button>
      </div>
      {note ? (
        <p className="quiet slate-note" role="status">
          {note}
        </p>
      ) : null}
      {adding ? (
        <form
          className="slate-idea-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!body.trim()) return;
            void bankIdea({ kind, title, body, source: "manual" }).then((made) => {
              if (!made) return;
              setAdding(false);
              setTitle("");
              setBody("");
            });
          }}
        >
          <div className="slate-form-row">
            <select
              aria-label="Idea kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as IdeaKind)}
            >
              {IDEA_KINDS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <input
              aria-label="Idea title"
              placeholder="A short name (optional)"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <textarea
            aria-label="Idea text"
            placeholder="The idea, in your words"
            value={body}
            autoFocus
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="actions">
            <button className="primary" type="submit" disabled={!body.trim()}>
              Add to bank
            </button>
            <button className="texty" type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {ideas.length === 0 ? (
        <p className="quiet slate-bank-empty">
          {bank.ideas.length === 0
            ? "The idea bank holds what you pull out of sessions until you place it in a book. Bank an idea or a starred line from any session, or add one here."
            : "No ideas match."}
        </p>
      ) : (
        <ul className="slate-ideas">
          {ideas.map((idea) => (
            <IdeaCard
              key={idea.id}
              idea={idea}
              from={idea.sessionId ? titles.get(idea.sessionId) : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function IdeaCard({ idea, from }: { idea: SlateIdea; from?: string }) {
  const saveIdea = useSlate((state) => state.saveIdea);
  const dropIdea = useSlate((state) => state.dropIdea);
  const open = useSlate((state) => state.open);
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [title, setTitle] = useState(idea.title);
  const [body, setBody] = useState(idea.body);
  const [kind, setKind] = useState<IdeaKind>(idea.kind);

  return (
    <li className="slate-idea">
      <div className="slate-idea-head">
        <span className="chip">{kindLabel(idea.kind)}</span>
        {editing ? (
          <input
            aria-label="Idea title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        ) : (
          <strong>{idea.title}</strong>
        )}
        {idea.source === "ai" ? <span className="quiet">from AI</span> : null}
      </div>
      {editing ? (
        <>
          <select
            aria-label="Idea kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as IdeaKind)}
          >
            {IDEA_KINDS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <textarea
            aria-label="Idea text"
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </>
      ) : (
        <p className="slate-idea-body">{idea.body}</p>
      )}
      <div className="slate-idea-meta">
        {from && idea.sessionId ? (
          <button className="texty" type="button" onClick={() => open(idea.sessionId!)}>
            From {from}
          </button>
        ) : null}
        {idea.placed.map((place) => (
          <span key={place.targetId} className="chip">
            Sent: {place.label}
          </span>
        ))}
      </div>
      <div className="actions">
        {editing ? (
          <>
            <button
              className="primary"
              type="button"
              disabled={!body.trim()}
              onClick={() => {
                void saveIdea({
                  ...idea,
                  kind,
                  title: title.trim() || idea.title,
                  body: body.trim(),
                });
                setEditing(false);
              }}
            >
              Save
            </button>
            <button
              className="texty"
              type="button"
              onClick={() => {
                setEditing(false);
                setTitle(idea.title);
                setBody(idea.body);
                setKind(idea.kind);
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              className="primary"
              type="button"
              aria-expanded={sending}
              onClick={() => setSending(!sending)}
            >
              Send to a book
            </button>
            <button className="ghost" type="button" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button className="texty" type="button" onClick={() => void dropIdea(idea.id)}>
              Drop
            </button>
          </>
        )}
      </div>
      {sending && !editing ? <IdeaSend idea={idea} onDone={() => setSending(false)} /> : null}
    </li>
  );
}

function PullPreview() {
  const plan = useSlate((state) => state.plan);
  const runPull = useSlate((state) => state.runPull);
  const cancel = useSlate((state) => state.cancelPull);
  if (!plan) return null;
  const chars = plan.parts.reduce((sum, part) => sum + part.length, 0);
  const tokens = estimateTokens(
    chars + (plan.question.length + plan.system.length) * plan.parts.length,
  );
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
  const first = plan.parts[0] ?? "";
  return (
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="slate-preview-title">
      <div className="welcome-card fill-preview">
        <p className="kind">This will be sent</p>
        <h2 id="slate-preview-title">Pull it apart</h2>
        <p>
          {plan.parts.length} {plan.parts.length === 1 ? "request" : "requests"} to {where}
          {plan.model ? ` (${plan.model})` : ""}. About {tokens.toLocaleString()} tokens of text in
          all. You can stop at any point.
        </p>
        <details>
          <summary>Instructions sent with the session</summary>
          <pre className="snapshot-card">{`${plan.system}\n\n${plan.question}`}</pre>
        </details>
        <details>
          <summary>
            {plan.parts.length === 1 ? "The session" : "First part of the session"}:{" "}
            {plan.sessionTitle}
          </summary>
          <pre className="snapshot-card">
            {first.length > 4000 ? `${first.slice(0, 4000)}…` : first}
          </pre>
        </details>
        <p className="quiet">
          Only this session's text is sent. No manuscript, canon or other sessions go with it. What
          comes back lands in the idea bank; the session itself is never changed.
        </p>
        <div className="actions">
          <button className="primary" type="button" onClick={() => void runPull()}>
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
