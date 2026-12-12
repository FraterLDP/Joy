import { useEffect, useRef, useState } from "react";
import { AiSettings } from "@joy/ai";
import { AppUpdates } from "@/components/AppUpdates";
import { SuggestionReview } from "@/components/SuggestionReview";
import type { Features } from "@/data/types";
import { ImportReview } from "@/modules/canon/ImportReview";
import { useProject } from "@/state/project";
import { useUi, type ThemeChoice } from "@/state/ui";

const edition = import.meta.env.VITE_JOY_EDITION;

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

const groups: { title: string; items: { key: keyof Features; label: string; detail: string }[] }[] =
  [
    {
      title: "Writing",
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
      ],
    },
    {
      title: "Desks",
      items: [
        { key: "plot", label: "Plot", detail: "The board of scenes and beats." },
        { key: "world", label: "World", detail: "The desk for people, places, and maps." },
        { key: "brainstorm", label: "Brainstorm", detail: "Questions beside the manuscript." },
      ],
    },
    {
      title: "Later",
      items: [
        { key: "maps", label: "Maps", detail: "Image maps, pins, and places." },
        { key: "timelines", label: "Timelines", detail: "Events on a calendar you define." },
        { key: "relationships", label: "Relationships", detail: "Family trees and faction webs." },
        { key: "secrets", label: "Secrets", detail: "Hide spoilers in a reader preview." },
        { key: "continuity", label: "Continuity", detail: "Flag contradictions in the story." },
        { key: "focusMode", label: "Focus mode", detail: "One kind of work at a time." },
        { key: "ai", label: "AI assistant", detail: "Optional. Off until you connect it." },
      ],
    },
  ];

export function SettingsView() {
  const opened = useProject((state) => state.opened);
  const updateFeatures = useProject((state) => state.updateFeatures);
  const updateGoal = useProject((state) => state.updateGoal);
  const renameProject = useProject((state) => state.renameProject);
  const rebuildIndex = useProject((state) => state.rebuildIndex);
  const backup = useProject((state) => state.backup);
  const busy = useProject((state) => state.busy);
  const theme = useUi((state) => state.theme);
  const setTheme = useUi((state) => state.setTheme);
  const importRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The first-run wizard's Import choice lands here, at the import panel.
    if (sessionStorage.getItem("joy-open-import") !== "1") return;
    sessionStorage.removeItem("joy-open-import");
    importRef.current?.scrollIntoView({ block: "start" });
    importRef.current?.querySelector<HTMLInputElement>('input[type="file"]')?.focus();
  }, []);
  if (!opened) return null;
  const features = opened.manifest.features;

  function toggle(key: keyof Features) {
    void updateFeatures({ ...features, [key]: !features[key] });
  }

  return (
    <div className="settings">
      <h1>Settings</h1>
      <p className="lede">
        Turn a desk off and its files stay where they are. Composition stays available.
      </p>
      <section>
        <h2>Appearance</h2>
        <label className="field">
          <span>Theme</span>
          <select value={theme} onChange={(event) => setTheme(event.target.value as ThemeChoice)}>
            <option value="system">Match this computer</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
      </section>
      {groups.map((group) => (
        <section key={group.title}>
          <h2>{group.title}</h2>
          {group.items.map((item) => {
            const locked = item.key === "ai" && edition !== "pioneer";
            return (
              <div className="toggle" key={item.key}>
                <div>
                  <strong>{item.label}</strong>
                  <div className="quiet">
                    {locked ? "Not included in the classic build." : item.detail}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={item.label}
                  aria-checked={features[item.key]}
                  disabled={locked}
                  onClick={() => toggle(item.key)}
                >
                  {features[item.key] ? "On" : "Off"}
                </button>
              </div>
            );
          })}
        </section>
      ))}
      <div ref={importRef} id="import">
        <ImportReview />
      </div>
      <AiSettings />
      <div id="suggestions">
        <SuggestionReview />
      </div>
      <AppUpdates />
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
        <p className="quiet">{opened.path}</p>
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
          <button className="ghost" type="button" onClick={() => void backup()}>
            Back up the project
          </button>
        </div>
      </section>
    </div>
  );
}
