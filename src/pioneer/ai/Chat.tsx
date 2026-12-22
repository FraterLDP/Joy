import { useEffect, useRef, useState } from "react";
import {
  buildPacket,
  cutNote,
  gateAi,
  type AiPacket,
  type AiReply,
  type PacketSource,
} from "@/data/aiPolicy";
import { EDIT_SYSTEM, readSceneEdits, type ReadEdits } from "@/data/sceneEdits";
import { defaultProjectAi, type OpenedProject } from "@/data/types";
import { SuggestionCard } from "@/components/SuggestionCards";
import { projectApi } from "@/persistence/api";
import { flushEditor } from "@/state/editorBridge";
import { useLibrary } from "@/state/library";
import { countWords } from "@/data/words";
import { recordHere } from "@/state/aiRecord";
import { useProject } from "@/state/project";
import { useSuggestions } from "@/state/suggestions";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { currentKey, rememberKey, sendPacket } from "./index";
import {
  DEFAULT_LIBRARY_TOKEN_BUDGET,
  contextPlan,
  manuscriptContext,
  scopes,
  selectLibraryContext,
  type Scope,
} from "./chatContext";
import {
  deleteChat,
  focusedQuestion,
  historyFor,
  listChats,
  privateChats,
  saveChat,
  type Conversation,
  type Turn,
} from "./chatStorage";
import { AiChoice, openAiSettings } from "./AiChoice";
import { ChapterSummaries } from "./ChapterSummaries";
import { checkModel } from "./providers";
import { completeWithChatGpt, useChatGpt, useLoadChatGpt } from "./chatgpt";
import { chatTargets, type ChatTarget } from "./chatTargets";
import "./chat.css";

/** Given to abort() by the Stop button, so text already written is kept. */
const STOPPED = "stopped by the writer";
const CONTINUE = "Continue from where you stopped.";

const lastModelByProject = new Map<string, string>();

const starters = [
  ["Character", "What does this person want, and what would they refuse?"],
  ["Plot", "What trouble follows from what is already true?"],
  ["What if", "What if the thing they want costs someone they love?"],
];

interface Selection {
  sceneId: string;
  text: string;
}

interface WritingProps {
  open: boolean;
  onOpen: (open: boolean) => void;
  selection: Selection | null;
}

function useChatAllowedHere() {
  const focus = useUi((state) => state.focus);
  const allowed = useProject((state) => state.opened?.manifest.ai?.allowChatInFocus);
  return !focus || Boolean(allowed);
}

export function ChatDesk() {
  return useChatAllowedHere() ? <ProjectChat brainstorm /> : null;
}

export function WritingChatButton({ open, onOpen }: Omit<WritingProps, "selection">) {
  const visible = useChatAllowedHere();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        event.shiftKey &&
        !event.altKey &&
        event.code === "KeyL" &&
        !event.repeat
      ) {
        event.preventDefault();
        onOpen(!open);
        if (open) button.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, open, onOpen]);
  return visible ? (
    <button
      ref={button}
      id="writing-chat-trigger"
      type="button"
      className="ghost"
      aria-expanded={open}
      aria-controls={open ? "writing-chat" : undefined}
      aria-keyshortcuts="Control+Shift+L"
      title="Chat (Ctrl+Shift+L)"
      onClick={() => onOpen(!open)}
    >
      Chat
    </button>
  ) : null;
}

export function WritingChat({ open, onOpen, selection }: WritingProps) {
  const visible = useChatAllowedHere();
  const close = () => {
    onOpen(false);
    document.getElementById("writing-chat-trigger")?.focus();
  };
  return visible && open ? (
    <aside
      className="writing-chat"
      id="writing-chat"
      aria-label="Writing chat"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !(event.target as HTMLElement).closest("dialog")
        )
          close();
      }}
    >
      <header className="chat-header">
        <h2>Chat beside the page</h2>
        <button type="button" className="ghost" onClick={close} autoFocus>
          Close chat
        </button>
      </header>
      <ProjectChat selection={selection} />
    </aside>
  ) : null;
}

export function AskSelection({ onAsk }: { onAsk: () => void }) {
  const visible = useChatAllowedHere();
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const ai = opened?.manifest.ai ?? defaultProjectAi();
  if (
    !visible ||
    !opened ||
    ai.sanctuary ||
    ai.privacy === "off" ||
    !contextPlan(opened, scene, "scene", ai, false, []).scenes.length
  )
    return null;
  return (
    <button
      type="button"
      className="note-button"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAsk}
    >
      Ask about selection
    </button>
  );
}

function ProjectChat({
  brainstorm,
  selection,
}: {
  brainstorm?: boolean;
  selection?: Selection | null;
}) {
  const opened = useProject((state) => state.opened);
  const ai = opened?.manifest.ai ?? defaultProjectAi();
  if (!opened) return null;
  if (ai.sanctuary)
    return (
      <p className="chat-state">
        This book is set to Never use AI, so chat is off. You can change that in{" "}
        <button className="texty" type="button" onClick={openAiSettings}>
          AI settings
        </button>
      </p>
    );
  if (ai.privacy !== "vault" && ai.privacy !== "connected") {
    return <AiChoice ai={ai} />;
  }
  return (
    <ConversationPanel
      key={JSON.stringify([opened.path, ai.dontSaveChatHistory ?? false])}
      project={opened}
      brainstorm={brainstorm}
      selection={selection}
    />
  );
}

/** The changes a turn asked for, reviewed here or in the margin of the scene. */
function TurnEdits({ id, latest }: { id: string; latest: boolean }) {
  const note = useSuggestions((state) => state.note);
  const item = useSuggestions((state) => state.file.items.find((entry) => entry.id === id));
  const scene = useProject((state) => state.scene);
  if (!item) return null;
  const here = scene?.id === item.sceneId;
  return (
    <>
      <SuggestionCard item={item} sceneBody={here ? scene?.body : undefined} inScene={here} />
      {latest && note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </>
  );
}

function editSummary({ edits, note, skipped }: ReadEdits, title: string, cut: boolean) {
  const count = (value: number) => `${value} ${value === 1 ? "change" : "changes"}`;
  return [
    note,
    edits.length ? `${count(edits.length)} suggested for ${title}.` : `No changes for ${title}.`,
    skipped
      ? `${count(skipped)} left out, because Joy could not tell where in the text ${skipped === 1 ? "it belongs" : "they belong"}.`
      : "",
    cut ? "The reply was cut short, so there may be more to change." : "",
  ]
    .filter(Boolean)
    .join(" ");
}

interface Pending {
  packet: AiPacket;
  turn: Turn;
  base: Turn[];
  /** The scene text the model is given, which its edits must match. */
  editing?: { sceneId: string; title: string; body: string };
  /** The suggestion a retry takes the place of. */
  replaces?: string;
  target: ChatTarget;
  policy: string;
}

function policy(project: OpenedProject) {
  return JSON.stringify([project.path, project.manifest.ai]);
}

function ConversationPanel({
  project,
  brainstorm,
  selection: offeredSelection,
}: {
  project: OpenedProject;
  brainstorm?: boolean;
  selection?: Selection | null;
}) {
  const ai = project.manifest.ai ?? defaultProjectAi();
  const memory = ai.dontSaveChatHistory ?? false;
  useLoadChatGpt();
  const account = useChatGpt((state) => state.active?.clientId ?? null);
  const models = useChatGpt((state) => state.models);
  const [modelChoice, setModelChoice] = useState(() => lastModelByProject.get(project.path) ?? "");
  const targets = chatTargets(ai, account, models);
  const target = modelChoice ? targets.find((item) => item.key === modelChoice) : targets[0];
  const providerKey = target?.kind === "chatgpt" ? target.key : undefined;
  const scene = useProject((state) => state.scene);
  const worldPath = useWorld((state) => state.path);
  const entries = useWorld((state) => state.bundle.entries);
  const libraryPath = useLibrary((state) => state.path);
  const libraryDocs = useLibrary((state) => state.docs);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [id, setId] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [question, setQuestion] = useState("");
  const [ignoredOffer, setIgnoredOffer] = useState<Selection | null>(null);
  const attached = offeredSelection !== ignoredOffer ? offeredSelection : null;
  const [scope, setScope] = useState<Scope>("scene");
  const [canon, setCanon] = useState(true);
  const [includeLibrary, setIncludeLibrary] = useState(false);
  const [preview, setPreview] = useState<Pending | null>(null);
  const [running, setRunning] = useState<"preparing" | "answering" | null>(null);
  /** The reply so far, while it is being written. */
  const [live, setLive] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const chat = chats.find((item) => item.id === id);
  const turns = chat?.turns ?? [];
  const snapshot = policy(project);
  const plan = contextPlan(
    project,
    scene,
    scope,
    ai,
    canon,
    worldPath === project.path ? entries.filter((entry) => !entry.secret) : [],
    providerKey,
    includeLibrary,
    libraryPath === project.path ? libraryDocs : [],
  );
  const summaryScope = scope === "book" || scope === "series";
  const wordEstimate = plan.scenes.reduce((sum, node) => sum + node.wordCount, 0);
  const chapterCount = new Set(plan.scenes.map((node) => node.parentId)).size;
  const history = historyFor(turns, plan.key);
  const libraryEstimate =
    plan.library.length > 0
      ? Math.min(
          DEFAULT_LIBRARY_TOKEN_BUDGET * 4,
          plan.library.reduce((sum, doc) => sum + doc.title.length + doc.body.length, 0),
        )
      : 0;
  const estimatedChars =
    (summaryScope ? Math.min(wordEstimate * 6, 24_000) + chapterCount * 900 : wordEstimate * 6) +
    plan.entries.reduce((sum, entry) => sum + entry.title.length + entry.body.length, 0) +
    libraryEstimate +
    history.reduce((sum, message) => sum + message.content.length, 0) +
    question.length +
    (attached?.text.length ?? 0);
  const disabled = !loaded || Boolean(running) || Boolean(preview) || saving;

  useEffect(() => {
    let mounted = true;
    const path = project.path;
    void (memory ? Promise.resolve(privateChats.get(path) ?? []) : listChats(path)).then(
      (items) => {
        if (!mounted) return;
        items = [...items].sort((a, b) => b.date.localeCompare(a.date));
        setChats(items);
        setId(items[0]?.id ?? "");
        setLoaded(true);
      },
      () => {
        if (mounted) setNote("Chat history could not be read. Close and reopen chat to retry.");
      },
    );
    return () => {
      mounted = false;
      active.current?.abort();
      active.current = null;
    };
  }, [project.path, memory]);

  useEffect(() => {
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [chat, running]);

  // Follows the reply down the page, unless the writer has scrolled up to read.
  useEffect(() => {
    const box = thread.current;
    if (live && box && box.scrollHeight - box.scrollTop - box.clientHeight < 120)
      box.scrollTop = box.scrollHeight;
  }, [live]);

  useEffect(() => {
    if (preview && !dialog.current?.open) dialog.current?.showModal();
  }, [preview]);

  function stillAllowed(value: string, context: string) {
    const { opened: current, scene: currentScene } = useProject.getState();
    const currentWorld = useWorld.getState();
    const currentLibrary = useLibrary.getState();
    const focus = useUi.getState().focus;
    return (
      current &&
      policy(current) === value &&
      (target?.kind !== "chatgpt" || useChatGpt.getState().active?.clientId === target.account) &&
      (!focus || current.manifest.ai?.allowChatInFocus) &&
      contextPlan(
        current,
        currentScene,
        scope,
        ai,
        canon,
        currentWorld.path === current.path
          ? currentWorld.bundle.entries.filter((entry) => !entry.secret)
          : [],
        providerKey,
        includeLibrary,
        currentLibrary.path === current.path ? currentLibrary.docs : [],
      ).key === context
    );
  }

  async function persist(next: Conversation) {
    setChats((items) => [next, ...items.filter((item) => item.id !== next.id)]);
    if (memory) {
      const items = privateChats.get(project.path) ?? [];
      privateChats.set(project.path, [next, ...items.filter((item) => item.id !== next.id)]);
    } else {
      try {
        await saveChat(project.path, next);
      } catch {
        setNote("Chat could not be saved. It is still visible here.");
      }
    }
  }

  function switchChat(next: string) {
    setId(next);
    setQuestion("");
    setIgnoredOffer(offeredSelection ?? null);
    setNote("");
    setRename(null);
    setConfirmDelete(false);
    requestAnimationFrame(() => input.current?.focus());
  }

  async function send(pending: Pending, controller: AbortController) {
    const signal = controller.signal;
    const model = pending.target;
    if (model.kind === "configured") checkModel(ai);
    const apiKey =
      model.kind === "configured" && ai.privacy === "connected"
        ? (currentKey(ai.host) ?? (await rememberKey(ai.host)))
        : null;
    signal.throwIfAborted();
    if (!stillAllowed(pending.policy, pending.turn.context))
      throw new Error("The available context changed. Review your message again.");
    if (model.kind === "configured" && ai.privacy === "connected" && !apiKey)
      throw new Error("Add your API key in AI settings, then retry.");

    setPreview(null);
    setRunning("answering");
    const { turn, base } = pending;
    const next: Conversation = {
      id: chat?.id ?? crypto.randomUUID(),
      date: chat?.date ?? new Date().toISOString(),
      title: chat?.title ?? turn.question.slice(0, 65),
      turns: [...base, turn],
    };
    setId(next.id);
    setQuestion("");
    setIgnoredOffer(offeredSelection ?? null);
    setConfirmDelete(false);
    setRename(null);
    await persist(next);
    signal.throwIfAborted();
    if (!stillAllowed(pending.policy, pending.turn.context))
      throw new Error("The available context changed. Review your message again.");

    const { editing } = pending;
    let written = "";
    let reply: AiReply;
    try {
      reply =
        model.kind === "chatgpt"
          ? { text: await completeWithChatGpt(pending.packet, model, project.path, signal) }
          : await sendPacket(pending.packet, {
              host: ai.host,
              model: ai.model,
              apiKey,
              signal,
              // Edits arrive as data, which is no use to read half written.
              onText: editing
                ? undefined
                : (text) => {
                    if (signal.aborted) return;
                    written = text;
                    setLive(text);
                  },
            });
      signal.throwIfAborted();
    } catch (error) {
      if (signal.reason !== STOPPED || !written.trim()) throw error;
      reply = { text: written, cut: "stopped" };
    }
    if (!stillAllowed(pending.policy, pending.turn.context)) return;
    if (!reply.text.trim())
      throw new Error("The model returned an empty reply. Check the model and retry.");
    if (editing) {
      const read = readSceneEdits(reply.text, editing.body, turn.selection);
      const suggestionId = read.edits.length ? crypto.randomUUID() : undefined;
      if (suggestionId) {
        await useSuggestions.getState().add(
          project.path,
          {
            id: suggestionId,
            kind: "scene-edit",
            // The question is chat, so it is not written down when chats are not kept.
            title: memory ? "Suggested edits" : turn.question.slice(0, 80),
            body: read.note,
            status: "open",
            created: new Date().toISOString(),
            source: model.label,
            sceneId: editing.sceneId,
            sceneTitle: editing.title,
            edits: read.edits,
          },
          pending.replaces,
        );
      }
      await persist({
        ...next,
        turns: [
          ...base,
          {
            ...turn,
            answer: editSummary(read, editing.title, Boolean(reply.cut)),
            edits: { sceneId: editing.sceneId, suggestionId },
          },
        ],
      });
      return;
    }
    await persist({
      ...next,
      turns: [...base, { ...turn, answer: reply.text, ...(reply.cut ? { cut: reply.cut } : {}) }],
    });
  }

  async function run(work: (controller: AbortController) => Promise<void>) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setRunning("preparing");
    setLive("");
    setNote("");
    try {
      await work(controller);
    } catch (error) {
      if (controller.signal.aborted) return;
      setNote(
        error instanceof TypeError
          ? ai.privacy === "vault"
            ? "Joy could not reach the local model. Start Ollama or LM Studio and check its connection settings."
            : "Joy could not reach the provider. Check your connection and retry."
          : error instanceof Error
            ? error.message
            : String(error),
      );
    } finally {
      if (active.current === controller) {
        active.current = null;
        setRunning(null);
        setLive("");
      }
    }
  }

  function prepare(
    text: string,
    attachment: Selection | null | undefined = attached,
    retry = false,
    edit = false,
  ) {
    if (disabled || !text.trim() || (edit && !canEdit)) return;
    if (!target) {
      setNote("Choose a chat model or connect one in AI settings.");
      return;
    }
    const selected =
      attachment && plan.scenes.some((node) => node.id === attachment.sceneId)
        ? attachment.text
        : undefined;
    const turn = {
      question: text.trim(),
      selection: selected,
      selectionSceneId: selected ? attachment?.sceneId : undefined,
      context: plan.key,
    };
    const base = retry ? turns.slice(0, -1) : turns;
    void run(async (controller) => {
      let editing: Pending["editing"];
      if (edit && scene) {
        // The last words typed must be on disk, or the edits would not match them.
        await flushEditor();
        const { body } = await (await projectApi()).readScene(project.path, scene.id);
        if (!body.trim()) throw new Error("This scene is empty, so there is nothing to edit.");
        const node = project.nodes.find((item) => item.id === scene.id);
        editing = { sceneId: scene.id, title: node?.title ?? "Scene", body };
      }
      const sources: PacketSource["scenes"] = editing
        ? [
            {
              id: editing.sceneId,
              title: editing.title,
              body: editing.body,
              chapterId: project.nodes.find((item) => item.id === scene?.id)?.parentId ?? undefined,
            },
          ]
        : await manuscriptContext(
            project,
            scene,
            plan.scenes,
            scope,
            focusedQuestion(turn),
            controller.signal,
            project.manifest.ai?.sealedChapters ?? [],
          );
      controller.signal.throwIfAborted();
      if (!stillAllowed(snapshot, plan.key))
        throw new Error("The available context changed. Review your message again.");
      const selectedLibrary = selectLibraryContext(
        plan.library,
        {
          question: turn.question,
          selection: selected,
          sceneText: scene?.body ?? "",
        },
        { ai },
      );
      const turnWithSources: Turn = {
        ...turn,
        ...(editing ? { edits: { sceneId: editing.sceneId } } : {}),
        ...(selectedLibrary.sources.length ? { librarySources: selectedLibrary.sources } : {}),
      };
      const packet = buildPacket({
        purpose: editing ? "Suggest edits" : brainstorm ? "Brainstorm" : "Writing chat",
        question: focusedQuestion(turn),
        entries: plan.entries,
        scenes: sources,
        library: selectedLibrary.chunks.map((chunk) => ({
          id: chunk.docId,
          title: chunk.docTitle,
          body: chunk.text,
        })),
      });
      packet.history = historyFor(base, plan.key);
      if (editing) {
        packet.system = EDIT_SYSTEM;
        packet.json = true;
      }
      const pending: Pending = {
        packet,
        turn: turnWithSources,
        base,
        policy: snapshot,
        target,
        editing,
        replaces: retry ? turns.at(-1)?.edits?.suggestionId : undefined,
      };
      const gate = gateAi({
        edition: "pioneer",
        ...ai,
        confirmed: false,
        scenes: editing ? sources : [],
        sealedChapterIds: ai.sealedChapters,
      });
      if (gate.action === "block") throw new Error(gate.reason);
      if (gate.action === "preview") setPreview(pending);
      else if (gate.action === "send") await send(pending, controller);
    });
  }

  const last = turns.at(-1);
  // Edits are for the page beside the chat, so they are not offered on the Brainstorm desk.
  const sceneChapter = project.nodes.find((node) => node.id === scene?.id)?.parentId;
  const canEdit =
    !brainstorm &&
    plan.scenes.some((node) => node.id === scene?.id) &&
    !(ai.sealedChapters ?? []).includes(sceneChapter ?? "");
  // Changes asked of one scene are not asked again of another.
  const canRetry = !last?.edits || (canEdit && last.edits.sceneId === scene?.id);
  const canAttach = attached && plan.scenes.some((node) => node.id === attached.sceneId);

  return (
    <div className={brainstorm ? "joy-chat brainstorm-chat" : "joy-chat"}>
      {brainstorm ? <h1>Questions beside the page</h1> : null}
      <div className="chat-controls">
        <label className="field">
          <span>Conversation</span>
          <select
            aria-label="Conversation"
            value={id}
            disabled={disabled}
            onChange={(event) => switchChat(event.target.value)}
          >
            <option value="">New conversation</option>
            {chats.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} · {new Date(item.date).toLocaleDateString()}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="ghost" disabled={disabled} onClick={() => switchChat("")}>
          New chat
        </button>
        {chat ? (
          <>
            <button
              type="button"
              className="texty"
              disabled={disabled}
              onClick={() => {
                setRename(chat.title);
                setConfirmDelete(false);
              }}
            >
              Rename
            </button>
            <button
              type="button"
              className="texty"
              disabled={disabled}
              onClick={() => {
                setConfirmDelete(true);
                setRename(null);
              }}
            >
              Delete
            </button>
          </>
        ) : null}
      </div>
      {rename !== null && chat ? (
        <form
          className="actions"
          onSubmit={(event) => {
            event.preventDefault();
            if (!rename.trim()) return;
            setSaving(true);
            void persist({ ...chat, title: rename.trim() }).finally(() => setSaving(false));
            setRename(null);
          }}
        >
          <input
            aria-label="Conversation title"
            autoFocus
            maxLength={120}
            value={rename}
            onChange={(event) => setRename(event.target.value)}
          />
          <button className="primary" type="submit">
            Save title
          </button>
          <button className="ghost" type="button" onClick={() => setRename(null)}>
            Cancel
          </button>
        </form>
      ) : null}
      {confirmDelete && chat ? (
        <div className="actions">
          <span>Delete this conversation?</span>
          <button
            className="ghost"
            type="button"
            disabled={saving}
            onClick={() => {
              setSaving(true);
              void (memory ? Promise.resolve() : deleteChat(project.path, chat.id))
                .then(() => {
                  const remaining = chats.filter((item) => item.id !== chat.id);
                  if (memory) privateChats.set(project.path, remaining);
                  setChats(remaining);
                  switchChat("");
                })
                .catch(() => setNote("Chat could not be deleted. Try again."))
                .finally(() => setSaving(false));
            }}
          >
            Delete conversation
          </button>
          <button className="ghost" type="button" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </div>
      ) : null}
      {memory ? <p className="quiet">Chat history stays in memory for this session.</p> : null}
      <div
        ref={thread}
        className="chat-thread"
        role="log"
        aria-label="Conversation thread"
        aria-busy={running === "answering"}
      >
        {turns.map((turn, index) => (
          <div key={index} className="chat-turn">
            <h3>You</h3>
            <p>{turn.question}</p>
            {turn.selection ? <blockquote>{turn.selection}</blockquote> : null}
            {turn.answer ? (
              <>
                <h3>Reply</h3>
                <p>{turn.answer}</p>
                {turn.cut ? <p className="quiet chat-cut">{cutNote(turn.cut)}</p> : null}
                {turn.edits?.suggestionId ? (
                  <TurnEdits id={turn.edits.suggestionId} latest={index === turns.length - 1} />
                ) : null}
                {turn.librarySources?.length ? (
                  <p className="quiet chat-sources">
                    Library sources: {turn.librarySources.map((source) => source.title).join(", ")}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="texty"
                  onClick={() => {
                    if (turn.answer)
                      void navigator.clipboard
                        .writeText(turn.answer)
                        .then(() => {
                          setCopied(index);
                          const words = countWords(turn.answer ?? "");
                          recordHere({ kind: "copied", task: "Writing chat", words });
                        })
                        .catch(() =>
                          setNote("Could not copy the reply. Select the text to copy it."),
                        );
                  }}
                >
                  {copied === index ? "Copied" : "Copy"}
                </button>
              </>
            ) : live && running === "answering" && index === turns.length - 1 ? (
              <>
                <h3>Reply</h3>
                <p>{live}</p>
              </>
            ) : null}
          </div>
        ))}
      </div>
      {last && !running ? (
        <div className="actions">
          <button
            className="texty chat-retry"
            type="button"
            disabled={disabled || !canRetry}
            onClick={() => {
              // Only restore a stored selection when its original scope is still permitted.
              const retrySelection =
                last.selection && last.context === plan.key && last.selectionSceneId
                  ? { sceneId: last.selectionSceneId, text: last.selection }
                  : null;
              prepare(last.question, retrySelection, true, Boolean(last.edits));
            }}
          >
            Retry last reply
          </button>
          {last.cut && last.cut !== "declined" && last.context === plan.key ? (
            <button
              className="texty chat-retry"
              type="button"
              disabled={disabled}
              onClick={() => prepare(CONTINUE, null)}
            >
              Continue the reply
            </button>
          ) : null}
        </div>
      ) : null}
      {brainstorm && !turns.length ? (
        <div className="actions">
          {starters.map(([label, prompt]) => (
            <button
              key={label}
              type="button"
              className="ghost"
              disabled={disabled}
              onClick={() => {
                setQuestion(prompt);
                prepare(prompt);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          prepare(question);
        }}
      >
        <div className="chat-model">
          <label className="field">
            <span>Model</span>
            <select
              aria-label="Chat model"
              value={target?.key ?? ""}
              disabled={disabled}
              onChange={(event) => {
                const selected = event.target.value;
                lastModelByProject.set(project.path, selected);
                setModelChoice(selected);
              }}
            >
              {!target ? <option value="">Choose a model</option> : null}
              {targets.map((choice) => (
                <option key={choice.key} value={choice.key}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          {target?.kind === "chatgpt" ? <p className="quiet">Using ChatGPT plan</p> : null}
          {targets.length === 0 ? (
            <p className="quiet">
              Connect a model in{" "}
              <button className="texty" type="button" onClick={openAiSettings}>
                AI settings
              </button>
              .
            </p>
          ) : null}
        </div>
        <div className="chat-controls">
          <label className="field">
            <span>Manuscript scope</span>
            <select
              value={scope}
              disabled={disabled}
              onChange={(event) => setScope(event.target.value as Scope)}
            >
              {Object.entries(scopes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="chat-canon">
            <input
              type="checkbox"
              checked={canon}
              disabled={disabled}
              onChange={(event) => setCanon(event.target.checked)}
            />{" "}
            Include canon
          </label>
          <label className="chat-canon">
            <input
              type="checkbox"
              checked={includeLibrary}
              disabled={disabled}
              onChange={(event) => setIncludeLibrary(event.target.checked)}
            />{" "}
            Library
          </label>
        </div>
        <p className="quiet chat-estimate">
          About {estimatedChars.toLocaleString()} characters
          {summaryScope
            ? " · Something from every chapter, and up to two relevant chapters or excerpts"
            : ""}
          {turns.some((turn) => turn.answer && turn.context !== plan.key)
            ? " · Earlier turns from a different AI scope or host stay out of this send"
            : ""}
        </p>
        {summaryScope ? (
          <ChapterSummaries
            project={project}
            scene={scene}
            scenes={plan.scenes}
            scopeKey={plan.key}
            target={target}
            disabled={disabled}
          />
        ) : null}
        <label className="field">
          <span>Message</span>
          <textarea
            ref={input}
            value={question}
            rows={3}
            disabled={disabled}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        {attached ? (
          <div className="chat-selection">
            <p className="quiet">
              {canAttach ? "Selected passage" : "The current scope excludes the selected passage."}
            </p>
            {canAttach ? <blockquote>{attached.text}</blockquote> : null}
            <button
              className="texty"
              type="button"
              disabled={disabled}
              onClick={() => {
                setIgnoredOffer(offeredSelection ?? null);
              }}
            >
              Remove selection
            </button>
          </div>
        ) : null}
        {note ? <p role="alert">{note}</p> : null}
        {running ? (
          <div className="actions">
            <span role="status">
              {running !== "answering"
                ? "Preparing context…"
                : live
                  ? "Writing…"
                  : "Waiting for a reply…"}
            </span>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                active.current?.abort(STOPPED);
                setNote("Stopped. You can retry or send another message.");
              }}
            >
              Stop
            </button>
          </div>
        ) : (
          <div className="actions">
            <button type="submit" className="primary" disabled={disabled || !question.trim()}>
              Send message
            </button>
            {canEdit ? (
              <button
                type="button"
                className="ghost"
                title="Ask for changes to this scene. You accept or reject each one."
                disabled={disabled || !question.trim()}
                onClick={() => prepare(question, attached, false, true)}
              >
                Suggest edits
              </button>
            ) : null}
          </div>
        )}
      </form>
      {preview ? (
        <dialog
          ref={dialog}
          className="chat-modal"
          aria-label="Send preview"
          onCancel={(event) => {
            event.preventDefault();
            setPreview(null);
          }}
        >
          <div className="welcome-card chat-preview">
            <h2>This will be sent</h2>
            <p className="quiet">
              {ai.privacy === "vault" ? "On this computer" : "Your own account"} ·{" "}
              {preview.target.label}
              {preview.target.kind === "chatgpt" ? " · Using ChatGPT plan" : ""}
              {summaryScope && plan.scenes.length
                ? " · Includes a summary or extract of each chapter"
                : ""}
            </p>
            <h3>Message</h3>
            <pre>{preview.packet.prompt}</pre>
            {preview.packet.system ? (
              <details>
                <summary>Instructions sent with it</summary>
                <pre>{preview.packet.system}</pre>
              </details>
            ) : null}
            {preview.packet.history?.length ? (
              <>
                <h3>Conversation history</h3>
                {preview.packet.history.map((message, i) => (
                  <pre key={i}>
                    {message.role === "user" ? "You" : "Reply"}: {message.content}
                  </pre>
                ))}
              </>
            ) : null}
            {preview.turn.librarySources?.length ? (
              <>
                <h3>Library documents</h3>
                <p className="quiet">
                  {preview.turn.librarySources.map((source) => source.title).join(", ")}
                </p>
              </>
            ) : null}
            <h3>Manuscript and canon</h3>
            <pre className="snapshot-card">
              {preview.packet.sentText || "No project text is attached."}
            </pre>
            <div className="actions">
              <button
                className="primary"
                type="button"
                disabled={Boolean(running)}
                onClick={() => {
                  setPreview(null);
                  if (preview.policy !== snapshot) {
                    setNote("The available context changed. Review your message again.");
                    return;
                  }
                  void run((controller) => send(preview, controller));
                }}
              >
                Send
              </button>
              <button
                className="ghost"
                type="button"
                autoFocus
                onClick={() => {
                  setPreview(null);
                  input.current?.focus();
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
