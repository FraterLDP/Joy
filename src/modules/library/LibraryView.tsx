import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { IconPlus } from "@/components/Icons";
import { TopBar } from "@/components/TopBar";
import {
  libraryFileToText,
  libraryTitleFromFileName,
  normalizeLibraryTags,
  type LibraryDoc,
} from "@/data/library";
import { errorMessage } from "@/lib/message";
import { registerPending } from "@/state/editorBridge";
import { useDrive } from "@/state/drive";
import { useLibrary } from "@/state/library";
import { useLibraryDrive } from "@/state/libraryDrive";
import "./library.css";

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function parseTagInput(raw: string): string[] {
  return normalizeLibraryTags(raw.split(","));
}

export function LibraryView() {
  const docs = useLibrary((state) => state.docs);
  const selectedId = useLibrary((state) => state.selectedId);
  const error = useLibrary((state) => state.error);
  const select = useLibrary((state) => state.select);
  const create = useLibrary((state) => state.create);
  const update = useLibrary((state) => state.update);
  const remove = useLibrary((state) => state.remove);
  const clearError = useLibrary((state) => state.clearError);

  const drive = useDrive((state) => state.status.available);
  const fromDrive = useLibraryDrive();
  const linked = docs.some((doc) => doc.drive);

  function addFromDrive() {
    setCreating(false);
    setNotice("");
    clearError();
    void fromDrive.add();
  }

  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newTags, setNewTags] = useState("");
  const [newBody, setNewBody] = useState("");
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    if (terms.length === 0) return docs;
    return docs.filter((doc) => {
      const haystack =
        `${doc.title}\n${doc.tags.join(" ")}\n${doc.sourceFileName ?? ""}\n${doc.body}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [docs, query]);

  const selected = docs.find((doc) => doc.id === selectedId) ?? null;

  async function importFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    setImporting(true);
    setNotice("");
    clearError();
    let added = 0;
    const failures: string[] = [];
    for (const file of list) {
      try {
        const body = await libraryFileToText(file.name, await file.arrayBuffer());
        const created = await create({
          title: libraryTitleFromFileName(file.name),
          sourceFileName: file.name,
          body,
          useInChat: true,
        });
        if (created) {
          added += 1;
          setCreating(false);
        }
      } catch (err) {
        failures.push(`${file.name}: ${errorMessage(err)}`);
      }
    }
    setImporting(false);
    if (failures.length > 0) {
      setNotice(failures.join(" "));
    } else if (added > 0) {
      setNotice(
        added === 1
          ? "Added 1 document to the Library."
          : `Added ${added} documents to the Library.`,
      );
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files?.length) {
      void importFiles(event.dataTransfer.files);
    }
  }

  async function submitNewNote() {
    const title = newTitle.trim() || "Untitled note";
    const created = await create({
      title,
      tags: parseTagInput(newTags),
      body: newBody,
      useInChat: true,
    });
    if (created) {
      setCreating(false);
      setNewTitle("");
      setNewTags("");
      setNewBody("");
      setNotice("Saved note to the Library.");
    }
  }

  return (
    <section
      className="library-desk view"
      onDragOver={(event) => {
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <TopBar>
        <span className="topbar-title">Library</span>
        <span className="quiet">
          {docs.length} {docs.length === 1 ? "document" : "documents"}
        </span>
        <span className="spacer" />
        <button
          className="ghost"
          type="button"
          disabled={importing}
          onClick={() => fileInput.current?.click()}
        >
          {importing ? "Importing…" : "Add files"}
        </button>
        {drive ? (
          <button
            className="ghost"
            type="button"
            disabled={fromDrive.busy !== ""}
            onClick={addFromDrive}
          >
            Add from Google Drive
          </button>
        ) : null}
        <button
          className="primary"
          type="button"
          onClick={() => {
            setCreating(true);
            setNotice("");
            clearError();
          }}
        >
          <IconPlus />
          New note
        </button>
      </TopBar>

      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}

      {fromDrive.error ? (
        <p className="banner" role="alert">
          {fromDrive.error}
        </p>
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept=".md,.txt,.docx,.pdf"
        multiple
        aria-label="Add library files"
        style={{ display: "none" }}
        onChange={(event) => {
          const files = event.target.files;
          if (files?.length) void importFiles(files);
          event.target.value = "";
        }}
      />

      <div className="library-layout">
        <aside className="library-list" aria-label="Library documents">
          <input
            className="library-search"
            type="search"
            aria-label="Search library"
            placeholder="Search library"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div
            className={dragging ? "library-dropzone active" : "library-dropzone"}
            aria-label="Drop library files"
          >
            <span>Drop .md, .txt, .docx, or .pdf files here</span>
            <button
              className="texty"
              type="button"
              disabled={importing}
              onClick={() => fileInput.current?.click()}
            >
              Choose files
            </button>
          </div>

          {fromDrive.busy === "choosing" ? (
            <div className="library-drive-wait" role="status">
              <span>
                Choose files on the Google page in your browser, then come back. Joy can open only
                the ones you choose.
              </span>
              <button className="texty" type="button" onClick={fromDrive.stopWaiting}>
                Stop waiting
              </button>
            </div>
          ) : fromDrive.busy === "adding" ? (
            <p className="quiet" role="status">
              Reading from Google Drive…
            </p>
          ) : fromDrive.notice ? (
            <p className="quiet" role="status">
              {fromDrive.notice}
            </p>
          ) : null}
          {drive && linked ? (
            <button
              className="texty library-drive-check"
              type="button"
              disabled={fromDrive.busy !== ""}
              onClick={() => void fromDrive.check()}
            >
              {fromDrive.busy === "checking" ? "Checking Google Drive…" : "Check Google Drive now"}
            </button>
          ) : null}

          {notice ? (
            <p className="quiet" role="status">
              {notice}
            </p>
          ) : null}

          <div className="library-items">
            {filtered.length === 0 ? (
              <p className="quiet">
                {docs.length === 0
                  ? "Store worldbuilding guides, style sheets, notes, and research here."
                  : "No library documents match that search."}
              </p>
            ) : (
              filtered.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className="library-row"
                  aria-current={!creating && selected?.id === doc.id ? "true" : undefined}
                  onClick={() => {
                    setCreating(false);
                    select(doc.id);
                    setNotice("");
                  }}
                >
                  <div className="library-row-head">
                    <span className="library-row-title">{doc.title}</span>
                    <span
                      className={doc.useInChat ? "library-chat-badge" : "library-chat-badge off"}
                    >
                      {doc.useInChat ? "In chat" : "Off"}
                    </span>
                  </div>
                  <div className="library-row-meta">
                    {doc.drive ? (
                      <span>
                        {fromDrive.changed[doc.id] ? "Changed in Google Drive" : "Google Drive"}
                      </span>
                    ) : doc.sourceFileName ? (
                      <span>{doc.sourceFileName}</span>
                    ) : null}
                    {doc.tags.slice(0, 3).map((tag) => (
                      <span key={tag} className="chip">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              ))
            )}
          </div>
        </aside>

        <div className="library-detail">
          {creating ? (
            <form
              className="library-page"
              onSubmit={(event) => {
                event.preventDefault();
                void submitNewNote();
              }}
            >
              <h2>New library note</h2>
              <label className="field">
                <span>Title</span>
                <input
                  aria-label="Note title"
                  autoFocus
                  placeholder="Worldbuilding guide, style sheet, or research note"
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                />
              </label>
              <label className="field">
                <span>Tags (comma-separated)</span>
                <input
                  aria-label="Note tags"
                  placeholder="worldbuilding, magic, style"
                  value={newTags}
                  onChange={(event) => setNewTags(event.target.value)}
                />
              </label>
              <label className="field">
                <span>Notes</span>
                <textarea
                  className="library-editor"
                  aria-label="Note content"
                  placeholder="Paste or write reference notes, guides, style sheets, or research…"
                  value={newBody}
                  onChange={(event) => setNewBody(event.target.value)}
                />
              </label>
              <div className="library-actions">
                <button className="primary" type="submit">
                  Save note
                </button>
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setNewTitle("");
                    setNewTags("");
                    setNewBody("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : selected ? (
            <LibraryDocumentEditor
              // The page keeps its own copy of the text, so new text from Drive starts it again.
              key={`${selected.id} ${selected.drive?.changed ?? ""}`}
              doc={selected}
              onSave={(patch) => update(selected.id, patch)}
              onDelete={async () => {
                await remove(selected.id);
                setNotice(`Removed "${selected.title}" from the Library.`);
              }}
            />
          ) : (
            <div className="library-empty">
              <h2>Keep your reference shelf close</h2>
              <p>
                Drop in worldbuilding guides, style sheets, and research notes (.md, .txt, .docx,
                .pdf), {drive ? "add files from Google Drive, " : ""}or paste a new note. Library
                documents stay outside your manuscript binder, word counts, and exports.
              </p>
              <div className="library-actions">
                <button
                  className="primary"
                  type="button"
                  onClick={() => fileInput.current?.click()}
                >
                  Choose files
                </button>
                {drive ? (
                  <button
                    className="ghost"
                    type="button"
                    disabled={fromDrive.busy !== ""}
                    onClick={addFromDrive}
                  >
                    Choose from Google Drive
                  </button>
                ) : null}
                <button className="ghost" type="button" onClick={() => setCreating(true)}>
                  New note
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function LibraryDocumentEditor({
  doc,
  onSave,
  onDelete,
}: {
  doc: LibraryDoc;
  onSave: (patch: {
    title?: string;
    tags?: string[];
    useInChat?: boolean;
    body?: string;
  }) => Promise<LibraryDoc | null>;
  onDelete: () => Promise<void>;
}) {
  const [title, setTitle] = useState(doc.title);
  const [body, setBody] = useState(doc.body);
  const [tagDraft, setTagDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [status, setStatus] = useState("");
  const changedInDrive = useLibraryDrive((state) => Boolean(state.changed[doc.id]));
  const gone = useLibraryDrive((state) => state.gone.includes(doc.id));
  const driveBusy = useLibraryDrive((state) => state.busy !== "");
  const { takeDrive, keepMine } = useLibraryDrive.getState();

  async function saveTitle() {
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(doc.title);
      return;
    }
    if (trimmed === doc.title) return;
    const saved = await onSave({ title: trimmed });
    if (saved) setStatus("Saved");
  }

  async function saveBody() {
    if (body === doc.body) return;
    const saved = await onSave({ body });
    if (saved) setStatus("Saved");
  }

  // The page saves when it loses focus. Closing the window must save it too.
  useEffect(() => {
    if (body === doc.body) return;
    return registerPending(() => onSave({ body }));
  }, [body, doc.body, onSave]);

  async function addTag() {
    const next = normalizeLibraryTags([...doc.tags, ...parseTagInput(tagDraft)]);
    setTagDraft("");
    if (next.length === doc.tags.length) return;
    const saved = await onSave({ tags: next });
    if (saved) setStatus("Saved");
  }

  async function removeTag(tag: string) {
    const saved = await onSave({ tags: doc.tags.filter((item) => item !== tag) });
    if (saved) setStatus("Saved");
  }

  return (
    <div className="library-page">
      <input
        className="title-input"
        aria-label="Document title"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          setStatus("");
        }}
        onBlur={() => void saveTitle()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void saveTitle();
          }
        }}
      />

      <div className="library-meta-bar">
        {doc.drive ? (
          <span>
            {gone
              ? "Not in Google Drive any more. This copy stays."
              : doc.edited
                ? "From Google Drive, changed here"
                : "From Google Drive"}
          </span>
        ) : doc.sourceFileName ? (
          <span>Source: {doc.sourceFileName}</span>
        ) : null}
        <span>Added {formatDate(doc.added)}</span>
        <span>library/{doc.slug}.md</span>
        <label className="toggle">
          <input
            type="checkbox"
            aria-label="Use in chat"
            checked={doc.useInChat}
            onChange={(event) => {
              void onSave({ useInChat: event.target.checked }).then((saved) => {
                if (saved) setStatus("Saved");
              });
            }}
          />
          Use in chat
        </label>
        {status ? (
          <span className="quiet" role="status">
            {status}
          </span>
        ) : null}
      </div>

      {changedInDrive ? (
        <div className="library-drive-choice" role="group" aria-label="Changed in Google Drive">
          <span>This document changed in Google Drive, and you changed it here too.</span>
          <button
            className="primary"
            type="button"
            disabled={driveBusy}
            onClick={() => void takeDrive(doc)}
          >
            Use the Drive version
          </button>
          <button
            className="ghost"
            type="button"
            disabled={driveBusy}
            onClick={() => void keepMine(doc)}
          >
            Keep mine
          </button>
          <span className="quiet">
            If you use the Drive version, yours is kept as a separate note.
          </span>
        </div>
      ) : null}

      <div className="library-tags-row">
        {doc.tags.map((tag) => (
          <span key={tag} className="library-tag-chip">
            {tag}
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              onClick={() => void removeTag(tag)}
            >
              ×
            </button>
          </span>
        ))}
        <form
          className="library-tag-form"
          onSubmit={(event) => {
            event.preventDefault();
            void addTag();
          }}
        >
          <input
            aria-label="Add tag"
            placeholder="Add tag…"
            value={tagDraft}
            onChange={(event) => setTagDraft(event.target.value)}
          />
          <button className="ghost" type="submit" disabled={!tagDraft.trim()}>
            Add tag
          </button>
        </form>
      </div>

      <textarea
        className="library-editor"
        aria-label="Document content"
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          setStatus("");
        }}
        onBlur={() => void saveBody()}
      />

      {confirmDelete ? (
        <div className="library-confirm-delete" role="alert">
          <span>Move “{doc.title}” to the trash?</span>
          <button className="primary" type="button" onClick={() => void onDelete()}>
            Move to trash
          </button>
          <button className="ghost" type="button" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="library-actions">
          <button className="primary" type="button" onClick={() => void saveBody()}>
            Save changes
          </button>
          <span className="spacer" />
          <button className="ghost" type="button" onClick={() => setConfirmDelete(true)}>
            Move to trash
          </button>
        </div>
      )}
    </div>
  );
}
