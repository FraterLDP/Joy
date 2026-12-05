import { useState } from "react";
import { countWords } from "@/data/words";
import { extractCandidates, type Candidate } from "@/data/extract";
import {
  docxToMarkdown,
  pdfToText,
  splitManuscript,
  type ImportedChapter,
} from "@/data/importText";
import { fieldsFor, templatesFor } from "@/data/templates";
import type { CanonEntry } from "@/data/worldTypes";
import { encodeBase64 } from "@/lib/base64";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

export function ImportReview() {
  const opened = useProject((state) => state.opened);
  const entries = useWorld((state) => state.bundle.entries);
  const [chapters, setChapters] = useState<ImportedChapter[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [note, setNote] = useState("");
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [types, setTypes] = useState<Record<string, string>>({});
  const templates = useWorld((state) => state.bundle.templates);
  if (!opened) return null;
  const project = opened;
  const book = project.nodes.find((node) => node.kind === "book");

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
    const known = entries.map((entry) => ({
      id: entry.id,
      name: entry.title,
      aliases: entry.aliases,
    }));
    setCandidates(
      extractCandidates(text, known).filter(
        (candidate) => !state.dismissed.includes(candidate.name.toLowerCase()),
      ),
    );
    setNote(nextChapters.length ? `Found ${nextChapters.length} chapters.` : "Nothing to split.");
  }

  async function addChapters() {
    if (!book) return;
    const api = await projectApi();
    const created: Awaited<ReturnType<typeof api.createNode>>[] = [];
    for (const chapter of chapters) {
      const chapterNode = await api.createNode(project.path, book.id, "chapter", chapter.title);
      const sceneNode = await api.createNode(project.path, chapterNode.id, "scene", chapter.title);
      const words = countWords(chapter.body);
      await api.writeScene(project.path, sceneNode.id, chapter.body, words, null, [], {
        ...sceneNode,
        wordCount: words,
      });
      created.push(chapterNode, { ...sceneNode, wordCount: words });
    }
    useProject.setState((state) =>
      state.opened
        ? { opened: { ...state.opened, nodes: [...state.opened.nodes, ...created] } }
        : {},
    );
    setNote("Added the chapters to this book.");
    setChapters([]);
  }

  async function accept(candidate: Candidate) {
    const now = new Date().toISOString();
    const entryType = types[candidate.name] ?? "character";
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
    const api = await projectApi();
    const state = await api.loadContinuity(project.path);
    const next = {
      ...state,
      dismissed: [...new Set([...state.dismissed, candidate.name.toLowerCase()])],
    };
    await api.writeContinuity(project.path, next);
    setDismissed(next.dismissed);
    setCandidates((current) => current.filter((item) => item.name !== candidate.name));
  }

  return (
    <section className="import-panel">
      <h2>Import</h2>
      <p className="quiet">
        Bring in a manuscript or an image. Text is split on headings. Nothing is sent off this
        computer. To build canon cards from chapters already in this project, open World, then Fill
        from book.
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
          <ul className="recent">
            {chapters.map((chapter) => (
              <li key={chapter.title}>
                {chapter.title} <span className="quiet">{countWords(chapter.body)} words</span>
              </li>
            ))}
          </ul>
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
                  {candidate.count} · {candidate.kind}
                </span>
                <div className="actions">
                  <select
                    aria-label={`Type for ${candidate.name}`}
                    value={types[candidate.name] ?? "character"}
                    onChange={(event) =>
                      setTypes((current) => ({ ...current, [candidate.name]: event.target.value }))
                    }
                  >
                    {templatesFor(templates).map((template) => (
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
          {dismissed.length} {dismissed.length === 1 ? "name" : "names"} set aside. Restore them
          under World, Fill from book.
        </p>
      ) : null}
    </section>
  );
}
