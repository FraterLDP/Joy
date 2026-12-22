import { DriveSync } from "./DriveSync";
import { useRef, useState } from "react";
import { Backups } from "@/components/Backups";
import { AiSettings, aiAvailable } from "@joy/ai";
import { AppUpdates } from "@/components/AppUpdates";
import { SharedTemplates } from "@/components/SharedTemplates";
import { ProjectRecord } from "@/components/ProjectRecord";
import { ReportProblem } from "@/components/ReportProblem";
import { SuggestionReview } from "@/components/SuggestionReview";
import { FORMS, formOf, type FormId } from "@/data/forms";
import type { Features, SpellingVariety } from "@/data/types";
import { ImportReview } from "@/modules/canon/ImportReview";
import { useProject } from "@/state/project";
import { BOOK_TYPEFACES } from "@/data/bookFonts";
import { useDrive } from "@/state/drive";
import { useSuggestions } from "@/state/suggestions";
import { useUi, type SettingsPage, type ThemeChoice } from "@/state/ui";

function TrashList() {
  const trash = useProject((state) => state.trash);
  const restoreTrash = useProject((state) => state.restoreTrash);
  const restoreAllTrash = useProject((state) => state.restoreAllTrash);
  return (
    <details className="fill-aside">
      <summary>
        Trash <span className="quiet">{trash.length}</span>
      </summary>
      <p className="quiet">
        Deleted scenes, chapters, books, wiki entries, maps, and library documents wait here.
        Restore puts them back.
      </p>
      {trash.length === 0 ? (
        <p className="quiet">Nothing in the trash.</p>
      ) : (
        <ul className="recent">
          {trash.map((item) => (
            <li key={item.id}>
              <span>
                {item.title}
                {item.parentTitle ? (
                  <span className="quiet"> was in {item.parentTitle}</span>
                ) : null}
              </span>
              <button className="ghost" type="button" onClick={() => void restoreTrash(item.id)}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      {trash.length > 0 ? (
        <button className="texty" type="button" onClick={() => void restoreAllTrash()}>
          Restore all
        </button>
      ) : null}
    </details>
  );
}

function BookGoalFields() {
  const opened = useProject((state) => state.opened);
  const sceneId = useProject((state) => state.scene?.id ?? null);
  const history = useProject((state) => state.history);
  const updateBookGoal = useProject((state) => state.updateBookGoal);
  const books = opened?.nodes.filter((node) => node.kind === "book") ?? [];
  const scene = opened?.nodes.find((node) => node.id === sceneId);
  const chapter = opened?.nodes.find((node) => node.id === scene?.parentId);
  const inferred = books.find((book) => book.id === chapter?.parentId)?.id ?? books[0]?.id ?? "";
  const [picked, setPicked] = useState(inferred);
  const bookId = books.some((book) => book.id === picked) ? picked : inferred;
  const goal = history.books[bookId] ?? { target: 0, deadline: "" };
  const days = Object.entries(history.days).sort(([a], [b]) => b.localeCompare(a));
  if (!opened || !bookId) return null;
  return (
    <>
      {books.length > 1 ? (
        <label className="field">
          <span>Book</span>
          <select
            aria-label="Book for the word target"
            value={bookId}
            onChange={(event) => setPicked(event.target.value)}
          >
            {books.map((book) => (
              <option key={book.id} value={book.id}>
                {book.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="field">
        <span>Book word target</span>
        <input
          type="number"
          min={0}
          aria-label="Book word target"
          value={goal.target || ""}
          onChange={(event) =>
            void updateBookGoal(bookId, Number(event.target.value), goal.deadline)
          }
        />
      </label>
      <label className="field">
        <span>Deadline</span>
        <input
          type="date"
          aria-label="Book deadline"
          value={goal.deadline}
          onChange={(event) => void updateBookGoal(bookId, goal.target, event.target.value)}
        />
      </label>
      <details className="fill-aside">
        <summary>
          Words per day <span className="quiet">{days.length}</span>
        </summary>
        {days.length === 0 ? <p className="quiet">No days recorded yet.</p> : null}
        <ul className="recent">
          {days.map(([day, words]) => (
            <li key={day}>
              <span>{day}</span>
              <span className="quiet">{words.toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

interface ToggleGroup {
  title: string;
  page: SettingsPage;
  items: { key: keyof Features; label: string; detail: string }[];
}

const groups: ToggleGroup[] = [
  {
    title: "While you write",
    page: "writing",
    items: [
      {
        key: "marginNotes",
        label: "Margin notes",
        detail: "Notes on a sentence, kept beside the page.",
      },
      {
        key: "snapshots",
        label: "Snapshots",
        detail: "Save a copy of a scene and compare it later.",
      },
      {
        key: "sessionGoals",
        label: "Session goals",
        detail: "A quiet word goal for this sitting.",
      },
      { key: "wordCount", label: "Word count", detail: "Show how long the scene is." },
      {
        key: "liveProofreading",
        label: "Live proofreading",
        detail: "Flag likely spelling, grammar, and punctuation slips as you type, offline.",
      },
    ],
  },
  {
    title: "Desks",
    page: "desks",
    items: [
      { key: "plot", label: "Plot", detail: "The board of scenes and beats." },
      { key: "world", label: "World", detail: "The desk for people, places, and maps." },
      {
        key: "brainstorm",
        label: "Brainstorm",
        detail: "Ask an AI model questions beside the manuscript.",
      },
    ],
  },
  {
    title: "Inside the desks",
    page: "desks",
    items: [
      { key: "maps", label: "Maps", detail: "Image maps, pins, and places." },
      { key: "timelines", label: "Timelines", detail: "Events on a calendar you define." },
      { key: "relationships", label: "Relationships", detail: "Family trees and faction webs." },
      { key: "secrets", label: "Secrets", detail: "Hide spoilers in a reader preview." },
      { key: "continuity", label: "Continuity", detail: "Flag contradictions in the story." },
      { key: "focusMode", label: "Focus mode", detail: "One kind of work at a time." },
    ],
  },
];

export function SettingsView({ phone = false }: { phone?: boolean }) {
  const opened = useProject((state) => state.opened);
  const updateFeatures = useProject((state) => state.updateFeatures);
  const unignoreWord = useProject((state) => state.unignoreWord);
  const ignoreWord = useProject((state) => state.ignoreWord);
  const updateForm = useProject((state) => state.updateForm);
  const updateSpelling = useProject((state) => state.updateSpelling);
  const dictionaryInput = useRef<HTMLInputElement>(null);
  const updateGoal = useProject((state) => state.updateGoal);
  const renameProject = useProject((state) => state.renameProject);
  const rebuildIndex = useProject((state) => state.rebuildIndex);
  const closeProject = useProject((state) => state.closeProject);
  const busy = useProject((state) => state.busy);
  const theme = useUi((state) => state.theme);
  const setTheme = useUi((state) => state.setTheme);
  const smartQuotes = useUi((state) => state.smartQuotes);
  const typewriter = useUi((state) => state.typewriter);
  const setTypewriter = useUi((state) => state.setTypewriter);
  const writingFont = useUi((state) => state.writingFont);
  const setWritingFont = useUi((state) => state.setWritingFont);
  const writingSize = useUi((state) => state.writingSize);
  const setWritingSize = useUi((state) => state.setWritingSize);
  const page = useUi((state) => state.settingsPage);
  const setPage = useUi((state) => state.setSettingsPage);
  const suggested = useSuggestions((state) => state.file.items.length > 0);
  const drive = useDrive((state) => state.status.available);
  if (!opened) return null;
  const features = opened.manifest.features;

  function toggle(key: keyof Features) {
    const current =
      key === "liveProofreading" ? (features.liveProofreading ?? true) : features[key];
    void updateFeatures({ ...features, [key]: !current });
  }

  // A group with nothing in it on this device is not offered.
  const pages: { id: SettingsPage; label: string }[] = [
    { id: "writing", label: "Writing" },
    { id: "project", label: "This project" },
    { id: "desks", label: "Desks" },
    ...(phone && !drive
      ? []
      : [{ id: "files" as const, label: phone ? "Google Drive" : "Import and backup" }]),
    ...(!phone && (aiAvailable() || suggested)
      ? [{ id: "ai" as const, label: aiAvailable() ? "AI" : "Suggestions" }]
      : []),
    { id: "help", label: "Help" },
  ];
  const shown = pages.some((item) => item.id === page) ? page : "writing";
  const toggles = groups
    .filter((group) => group.page === shown)
    .map((group) => (
      <section key={group.title}>
        <h2>{group.title}</h2>
        {group.items.map((item) => {
          // Nothing about AI shows in the edition without it.
          if (item.key === "brainstorm" && !aiAvailable()) return null;
          const enabled =
            item.key === "liveProofreading"
              ? (features.liveProofreading ?? true)
              : Boolean(features[item.key]);
          return (
            <div className="toggle" key={item.key}>
              <div>
                <strong>{item.label}</strong>
                <div className="quiet">{item.detail}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-label={item.label}
                aria-checked={enabled}
                onClick={() => toggle(item.key)}
              >
                {enabled ? "On" : "Off"}
              </button>
            </div>
          );
        })}
      </section>
    ));

  return (
    <div className="settings">
      <h1>Settings</h1>
      <div className="segmented settings-pages" role="group" aria-label="Settings groups">
        {pages.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={shown === item.id}
            onClick={() => setPage(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {shown === "writing" ? (
        <>
          <section>
            <h2>Appearance</h2>
            <label className="field">
              <span>Theme</span>
              <select
                value={theme}
                onChange={(event) => setTheme(event.target.value as ThemeChoice)}
              >
                <option value="system">Match this {phone ? "phone" : "computer"}</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <label className="quiet settings-check">
              <input
                type="checkbox"
                checked={typewriter}
                aria-label="Typewriter scrolling"
                onChange={(event) => setTypewriter(event.target.checked)}
              />{" "}
              Typewriter scrolling
            </label>
            <label className="quiet settings-check">
              <input
                type="checkbox"
                checked={smartQuotes}
                onChange={(event) => useUi.getState().setSmartQuotes(event.target.checked)}
              />{" "}
              Curly quotes and long dashes as I type
            </label>
            <label className="field">
              <span>Writing font</span>
              <select
                aria-label="Writing font"
                value={writingFont}
                onChange={(event) => setWritingFont(event.target.value)}
              >
                <option value="">Newsreader</option>
                {BOOK_TYPEFACES.map((face) => (
                  <option key={face.id} value={face.id}>
                    {face.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Writing size</span>
              <select
                aria-label="Writing size"
                value={writingSize === 16 || writingSize === 22 ? String(writingSize) : "19"}
                onChange={(event) => setWritingSize(Number(event.target.value))}
              >
                <option value="16">16</option>
                <option value="19">19</option>
                <option value="22">22</option>
              </select>
            </label>
            <p className="quiet">
              The page you write on. Stored on this {phone ? "phone" : "computer"}, not in the book.
            </p>
          </section>

          {toggles}
          <section>
            <h2>Spelling</h2>
            <p className="quiet">These two belong to this project, and travel with it.</p>
            <label className="field">
              <span>English spelling</span>
              <select
                value={opened.manifest.spelling || "any"}
                onChange={(event) => void updateSpelling(event.target.value as SpellingVariety)}
              >
                <option value="any">American or British</option>
                <option value="american">American (color, gray)</option>
                <option value="british">British (colour, grey)</option>
              </select>
            </label>
            <label className="field">
              <span>Custom dictionary</span>
              <input
                ref={dictionaryInput}
                aria-label="Add a dictionary word"
                placeholder="Add a word"
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  const word = event.currentTarget.value;
                  event.currentTarget.value = "";
                  if (word.trim()) void ignoreWord(word);
                }}
              />
            </label>
            <button
              className="ghost"
              type="button"
              onClick={() => {
                const word = dictionaryInput.current?.value ?? "";
                if (dictionaryInput.current) dictionaryInput.current.value = "";
                if (word.trim()) void ignoreWord(word);
              }}
            >
              Add word
            </button>
            {opened.manifest.dictionary?.length ? (
              <div className="field">
                <span>Ignored words in this project</span>
                <div className="chips">
                  {opened.manifest.dictionary.map((word) => (
                    <span key={word} className="chip dictionary-chip">
                      {word}
                      <button
                        type="button"
                        aria-label={`Stop ignoring ${word}`}
                        onClick={() => void unignoreWord(word)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
      {shown === "project" ? (
        <>
          <section>
            <h2>This project</h2>
            <label className="field">
              <span>Name</span>
              <input
                defaultValue={opened.manifest.name}
                onBlur={(event) => {
                  if (event.target.value.trim() && event.target.value !== opened.manifest.name) {
                    void renameProject(event.target.value);
                  }
                }}
              />
            </label>
            {phone ? null : <p className="quiet">{opened.path}</p>}
            <label className="field">
              <span>Kind of project</span>
              <select
                value={formOf(opened.manifest.form).id}
                onChange={(event) => void updateForm(event.target.value as FormId)}
              >
                {FORMS.map((form) => (
                  <option key={form.id} value={form.id}>
                    {form.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="quiet">
              Sets the names Joy uses and what it offers first. Your pages stay as they are.
            </p>
            <label className="field">
              <span>Session goal, in words</span>
              <input
                type="number"
                min={1}
                value={opened.manifest.sessionGoalWords}
                onChange={(event) => void updateGoal(Number(event.target.value))}
              />
            </label>
            <BookGoalFields />
            <div className="actions">
              <button
                className="ghost"
                type="button"
                disabled={busy}
                onClick={() => void rebuildIndex()}
              >
                Rebuild search index
              </button>
              <button
                className="ghost"
                type="button"
                disabled={busy}
                onClick={() => void closeProject()}
              >
                Close project
              </button>
            </div>
            <TrashList />
          </section>
          <SharedTemplates />
          <ProjectRecord />
        </>
      ) : null}
      {shown === "desks" ? (
        <>
          <p className="lede">
            Turn a desk off and its files stay where they are. Composition stays available.
          </p>
          {toggles}
        </>
      ) : null}
      {shown === "files" ? (
        <>
          {phone ? null : (
            <>
              <div id="import">
                <ImportReview />
              </div>
              <Backups />
            </>
          )}
          <DriveSync />
        </>
      ) : null}
      {shown === "ai" ? (
        <>
          <AiSettings />
          <div id="suggestions">
            <SuggestionReview />
          </div>
        </>
      ) : null}
      {shown === "help" ? (
        <>
          <section>
            <h2>Report a problem</h2>
            <ReportProblem />
          </section>
          {phone ? null : <AppUpdates />}
        </>
      ) : null}
    </div>
  );
}
