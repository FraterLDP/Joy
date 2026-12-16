import { useState } from "react";
import { countWords } from "@/data/words";
import { readManuscript, type Candidate } from "@/data/extract";
import { proposalsFromReading } from "@/data/canonFill";
import { useCanonFill } from "@/state/canonFill";
import {
  docxToMarkdown,
  pdfToText,
  splitManuscript,
  type ImportedChapter,
} from "@/data/importText";
import {
  addImportedChapters,
  bookChoices,
  bookTitleFromFile,
  defaultBookId,
  type ImportTarget,
} from "@/data/importTarget";
import { fieldsFor, templatesFor } from "@/data/templates";
import type { CanonEntry } from "@/data/worldTypes";
import { encodeBase64 } from "@/lib/base64";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

const NEW_BOOK = "new";

export function ImportReview() {
  const opened = useProject((state) => state.opened);
  const activeId = useProject((state) => state.scene?.id ?? null);
  const entries = useWorld((state) => state.bundle.entries);
  const customTemplates = useWorld((state) => state.bundle.templates);
  const [chapters, setChapters] = useState<ImportedChapter[]>([]);
  const [keepFront, setKeepFront] = useState(true);
  const [target, setTarget] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newSeries, setNewSeries] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [types, setTypes] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [dismissed, setDismissed] = useState<string[]>([]);
  if (!opened) return null;
  const project = opened;
  const books = bookChoices(project.nodes);
  const series = project.nodes.filter((node) => node.kind === "series");
  const chosen =
    target && (target === NEW_BOOK || books.some((book) => book.id === target))
      ? target
      : (defaultBookId(project.nodes, activeId) ?? NEW_BOOK);
  const seriesId =
    newSeries && series.some((item) => item.id === newSeries) ? newSeries : (series[0]?.id ?? null);
  const entryTypes = templatesFor(customTemplates);
  const front = chapters.find((chapter) => chapter.frontMatter);
  const body = chapters.filter((chapter) => !chapter.frontMatter);

  async function onFile(file: File) {
    const path = project.path;
    const api = await projectApi();
    const state = await api.loadContinuity(path);
    setDismissed(state.dismissed);
    const lower = file.name.toLowerCase();
    if (/\.(png|jpe?g|gif|webp|svg)$/.test(lower)) {
      const stored = await api.writeAsset(
        path,
        file.name,
        encodeBase64(new Uint8Array(await file.arrayBuffer())),
      );
      setNote(`Saved ${stored} with the project images.`);
      return;
    }
    let text = "";
    if (lower.endsWith(".docx")) text = await docxToMarkdown(await file.arrayBuffer());
    else if (lower.endsWith(".pdf")) text = await pdfToText(await file.arrayBuffer());
    else text = await file.text();
    const nextChapters = splitManuscript(text);
    setChapters(nextChapters);
    setKeepFront(true);
    setNewTitle(bookTitleFromFile(file.name));
    const known = entries.map((entry) => ({
      id: entry.id,
      name: entry.title,
      aliases: entry.aliases,
    }));
    const reading = readManuscript(
      nextChapters
        .filter((chapter) => !chapter.frontMatter)
        .map((chapter) => ({ title: chapter.title, body: chapter.body })),
      known,
      state.dismissed,
    );
    setCandidates([...reading.characters, ...reading.places]);
    await useCanonFill.getState().load(path);
    await useCanonFill
      .getState()
      .offer(proposalsFromReading(reading, useWorld.getState().bundle.templates), reading.links);
    const count = nextChapters.filter((chapter) => !chapter.frontMatter).length;
    const hasFront = nextChapters.some((chapter) => chapter.frontMatter);
    setNote(
      nextChapters.length
        ? `Found ${count} ${count === 1 ? "chapter" : "chapters"}.${hasFront ? " The text before the first heading is front matter." : ""}`
        : "Nothing to split.",
    );
  }

  async function addChapters() {
    const destination: ImportTarget =
      chosen === NEW_BOOK
        ? {
            kind: "new",
            seriesId,
            title: newTitle.trim() || "Imported book",
            seriesTitle: project.manifest.name,
          }
        : { kind: "book", bookId: chosen };
    const api = await projectApi();
    const created = await addImportedChapters(
      api,
      project.path,
      destination,
      chapters.filter((chapter) => !chapter.frontMatter || keepFront),
    );
    useProject.setState((state) =>
      state.opened
        ? { opened: { ...state.opened, nodes: [...state.opened.nodes, ...created] } }
        : {},
    );
    const book = created.find((node) => node.kind === "book");
    if (book) setTarget(book.id);
    setNote("Added the chapters to this book.");
    setChapters([]);
  }

  async function accept(candidate: Candidate) {
    const entryType = types[candidate.name] ?? (candidate.kind === "place" ? "place" : "character");
    const now = new Date().toISOString();
    const entry: CanonEntry = {
      id: crypto.randomUUID(),
      entryType,
      title: candidate.name,
      aliases: [],
      tags: [],
      secret: false,
      spoilerLevel: 0,
      fields: fieldsFor(entryType, useWorld.getState().bundle.templates),
      progressions: [],
      links: [],
      body: candidate.sample,
      created: now,
      updated: now,
    };
    await useWorld.getState().saveEntry(entry);
    await useCanonFill.getState().dropName(candidate.name);
    setCandidates((current) => current.filter((item) => item.name !== candidate.name));
  }

  async function merge(candidate: Candidate) {
    const target = entries.find((entry) => entry.id === candidate.existingId) ?? entries[0];
    if (!target) return;
    await useWorld.getState().saveEntry({
      ...target,
      aliases: [...new Set([...target.aliases, candidate.name])],
    });
    setCandidates((current) => current.filter((item) => item.name !== candidate.name));
  }

  async function reject(candidate: Candidate) {
    await useCanonFill.getState().addStop(candidate.name);
    setDismissed(useCanonFill.getState().dismissed);
    setCandidates((current) => current.filter((item) => item.name !== candidate.name));
  }

  return (
    <section className="import-panel">
      <h2>Import</h2>
      <p className="quiet">
        Bring in a manuscript or an image. Text is split on headings. Nothing is sent off this
        computer.
      </p>
      <input
        type="file"
        aria-label="Import a file"
        accept=".docx,.pdf,.txt,.md,.markdown,.png,.jpg,.jpeg,.gif,.webp,.svg"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void onFile(file);
        }}
      />
      {note ? <p>{note}</p> : null}
      {chapters.length > 0 ? (
        <>
          {front ? (
            <label className="import-front">
              <input
                type="checkbox"
                checked={keepFront}
                onChange={(event) => setKeepFront(event.target.checked)}
              />
              <span>
                {front.title}{" "}
                <span className="quiet">
                  {countWords(front.body)} words · title page, copyright and anything else before
                  the first chapter
                </span>
              </span>
            </label>
          ) : null}
          <ul className="recent">
            {body.map((chapter, index) => (
              <li key={`${index}-${chapter.title}`}>
                {chapter.title} <span className="quiet">{countWords(chapter.body)} words</span>
              </li>
            ))}
          </ul>
          <div className="import-target">
            <label className="field">
              <span>Add to book</span>
              <select value={chosen} onChange={(event) => setTarget(event.target.value)}>
                {books.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.label}
                  </option>
                ))}
                <option value={NEW_BOOK}>New book</option>
              </select>
            </label>
            {chosen === NEW_BOOK ? (
              <>
                <label className="field">
                  <span>New book title</span>
                  <input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} />
                </label>
                {series.length > 0 ? (
                  <label className="field">
                    <span>In series</span>
                    <select
                      value={seriesId ?? ""}
                      onChange={(event) => setNewSeries(event.target.value)}
                    >
                      {series.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </>
            ) : null}
          </div>
          <button className="primary" type="button" onClick={() => void addChapters()}>
            Add to this book
          </button>
        </>
      ) : null}
      {candidates.length > 0 ? (
        <>
          <p className="kind">Possible names</p>
          <ul className="recent">
            {candidates.map((candidate) => (
              <li key={candidate.name}>
                <strong>{candidate.name}</strong>
                <span className="quiet">
                  {" "}
                  {candidate.count} {candidate.count === 1 ? "mention" : "mentions"}
                  {candidate.kind === "place" ? " · place" : ""}
                </span>
                {candidate.sample ? <p className="quiet">{candidate.sample}</p> : null}
                <div className="actions">
                  <select
                    aria-label={`Entry type for ${candidate.name}`}
                    value={
                      types[candidate.name] ?? (candidate.kind === "place" ? "place" : "character")
                    }
                    onChange={(event) =>
                      setTypes((current) => ({ ...current, [candidate.name]: event.target.value }))
                    }
                  >
                    {entryTypes.map((template) => (
                      <option key={template.slug} value={template.slug}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                  <button className="ghost" type="button" onClick={() => void accept(candidate)}>
                    Accept
                  </button>
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => void merge(candidate)}
                    disabled={!candidate.existingId && entries.length === 0}
                  >
                    Merge
                  </button>
                  <button className="texty" type="button" onClick={() => void reject(candidate)}>
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {dismissed.length > 0 ? (
        <p className="quiet">
          {dismissed.length} names set aside. Restore them under World, Fill from book.
        </p>
      ) : null}
    </section>
  );
}
