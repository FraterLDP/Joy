import { useState } from "react";
import { countWords } from "@/data/words";
import {
  countsByScene,
  findInScenes,
  replaceRanges,
  sameMatch,
  type ReplaceScope,
  type TextMatch,
} from "@/data/replace";
import { projectApi } from "@/persistence/api";
import { flushEditor, holdEditor, releaseEditor } from "@/state/editorBridge";
import { useProject } from "@/state/project";

export function ReplaceReview() {
  const opened = useProject((state) => state.opened);
  const sceneChanged = useProject((state) => state.sceneChanged);
  const openSceneId = useProject((state) => state.scene?.id ?? null);
  const [find, setFind] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [scope, setScope] = useState<ReplaceScope>("project");
  const [scopeId, setScopeId] = useState("");
  const [matches, setMatches] = useState<TextMatch[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [searched, setSearched] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (!opened) return null;
  const books = opened.nodes.filter((node) => node.kind === "book");
  const chapters = opened.nodes.filter((node) => node.kind === "chapter");
  const chosenId =
    scope === "project"
      ? null
      : scopeId || (scope === "book" ? books[0]?.id : chapters[0]?.id) || null;
  const counts = countsByScene(matches);
  const pickedSet = new Set(picked);

  async function preview() {
    const needle = find;
    if (!needle) {
      setMatches([]);
      setPicked([]);
      setSearched(true);
      setNote("Type the words to find.");
      return;
    }
    if (!opened) return;
    setBusy(true);
    setNote("");
    try {
      await flushEditor();
      const prose = await (await projectApi()).listProse(opened.path);
      const found = findInScenes(opened.nodes, prose, {
        find: needle,
        caseSensitive,
        wholeWord,
        scope,
        scopeId: chosenId,
      });
      setMatches(found);
      setPicked(found.map((match) => match.id));
      setSearched(true);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The search could not be read.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    const needle = find;
    const selected = matches.filter((match) => pickedSet.has(match.id));
    if (!opened || !needle || selected.length === 0) return;
    setBusy(true);
    setNote("");
    try {
      await flushEditor();
      const api = await projectApi();
      const byScene = new Map<string, TextMatch[]>();
      for (const match of selected) {
        const list = byScene.get(match.sceneId) ?? [];
        list.push(match);
        byScene.set(match.sceneId, list);
      }
      let changed = 0;
      let skipped = 0;
      for (const [sceneId, ranges] of byScene) {
        const node = opened.nodes.find((item) => item.id === sceneId);
        if (!node) {
          skipped += ranges.length;
          continue;
        }
        // Hold the open scene's editor before reading, so what was just typed is saved
        // first and the replacement starts from it. Release it again if nothing changes,
        // or the editor would stop saving.
        const open = sceneId === openSceneId;
        if (open) await holdEditor(sceneId);
        let replaced = false;
        try {
          const current = await api.readScene(opened.path, sceneId);
          const live = ranges.filter((match) =>
            sameMatch(current.body, match, needle, caseSensitive),
          );
          skipped += ranges.length - live.length;
          if (live.length === 0) continue;
          const body = replaceRanges(current.body, live, replacement);
          if (body === current.body) continue;
          const scene = await api.replaceSceneText(
            opened.path,
            sceneId,
            body,
            countWords(body),
            current.notes,
            node,
            `Before replacing “${needle.slice(0, 40)}”`,
          );
          sceneChanged(scene, countWords(body));
          replaced = true;
          changed += 1;
        } finally {
          if (open && !replaced) releaseEditor(sceneId);
        }
      }
      setMatches([]);
      setPicked([]);
      setSearched(false);
      const scenes = changed === 1 ? "scene" : "scenes";
      const missed = skipped ? ` ${skipped} no longer matched and were left.` : "";
      setNote(
        changed
          ? `Replaced text in ${changed} ${scenes}.${missed}`
          : `Nothing was replaced.${missed}`,
      );
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The replacement could not be written.");
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setPicked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  return (
    <details className="fill-aside">
      <summary>Find and replace</summary>
      <p className="quiet">
        Search every scene, then replace only the matches you leave checked. Each changed scene
        keeps a snapshot of the earlier text.
      </p>
      <label className="field">
        <span>Find</span>
        <input aria-label="Find" value={find} onChange={(event) => setFind(event.target.value)} />
      </label>
      <label className="field">
        <span>Replace with</span>
        <input
          aria-label="Replace with"
          value={replacement}
          onChange={(event) => setReplacement(event.target.value)}
        />
      </label>
      <label className="quiet">
        <input
          type="checkbox"
          checked={caseSensitive}
          onChange={(event) => setCaseSensitive(event.target.checked)}
        />{" "}
        Case sensitive
      </label>
      <label className="quiet">
        <input
          type="checkbox"
          checked={wholeWord}
          onChange={(event) => setWholeWord(event.target.checked)}
        />{" "}
        Whole word
      </label>
      <label className="field">
        <span>Scope</span>
        <select
          aria-label="Search scope"
          value={scope}
          onChange={(event) => setScope(event.target.value as ReplaceScope)}
        >
          <option value="project">Whole project</option>
          <option value="book">One book</option>
          <option value="chapter">One chapter</option>
        </select>
      </label>
      {scope === "book" ? (
        <label className="field">
          <span>Book</span>
          <select
            aria-label="Book to search"
            value={chosenId ?? ""}
            onChange={(event) => setScopeId(event.target.value)}
          >
            {books.map((book) => (
              <option key={book.id} value={book.id}>
                {book.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {scope === "chapter" ? (
        <label className="field">
          <span>Chapter</span>
          <select
            aria-label="Chapter to search"
            value={chosenId ?? ""}
            onChange={(event) => setScopeId(event.target.value)}
          >
            {chapters.map((chapter) => (
              <option key={chapter.id} value={chapter.id}>
                {chapter.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="actions">
        <button className="ghost" type="button" disabled={busy} onClick={() => void preview()}>
          Find matches
        </button>
        <button
          className="primary"
          type="button"
          disabled={busy || picked.length === 0}
          onClick={() => void apply()}
        >
          Replace selected
        </button>
      </div>
      {searched && matches.length === 0 ? <p className="quiet">Nothing matched.</p> : null}
      {counts.length > 0 ? (
        <ul className="recent">
          {counts.map((scene) => (
            <li key={scene.sceneId}>
              <span>{scene.title}</span>
              <span className="quiet">
                {scene.count} {scene.count === 1 ? "match" : "matches"}
              </span>
            </li>
          ))}
          {matches.map((match) => (
            <li key={match.id}>
              <label className="quiet">
                <input
                  type="checkbox"
                  checked={pickedSet.has(match.id)}
                  onChange={() => toggle(match.id)}
                />{" "}
                {match.snippet}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </details>
  );
}
