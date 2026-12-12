import { useEffect, useRef, useState } from "react";
import { normalizeAutoBackup, type AutoBackupSettings } from "@/data/autoBackup";
import { projectApi } from "@/persistence/api";
import { AiSettings } from "@joy/ai";
import { AppUpdates } from "@/components/AppUpdates";
import { SuggestionReview } from "@/components/SuggestionReview";
import type { Features } from "@/data/types";
import { ImportReview } from "@/modules/canon/ImportReview";
import { useProject } from "@/state/project";
import { useUi, type ThemeChoice } from "@/state/ui";

const edition = import.meta.env.VITE_JOY_EDITION;

function AutoBackup() {
  const opened = useProject((state) => state.opened);
  const path = opened?.path ?? "";
  const [settings, setSettings] = useState<AutoBackupSettings | null>(null);

  useEffect(() => {
    if (!path) return;
    let live = true;
    void projectApi()
      .then((api) => api.readAutoBackup(path))
      .then((next) => {
        if (live) setSettings(normalizeAutoBackup(next));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [path]);

  if (!opened || !settings) return null;

  async function save(next: AutoBackupSettings) {
    const saved = await (
      await projectApi()
    ).writeAutoBackup(opened!.path, normalizeAutoBackup(next));
    setSettings(saved);
  }

  return (
    <>
      <label className="field">
        <span>Automatic backup</span>
        <select
          aria-label="Automatic backup"
          value={settings.when}
          onChange={(event) =>
            void save({ ...settings, when: event.target.value as AutoBackupSettings["when"] })
          }
        >
          <option value="off">Off</option>
          <option value="open">When the project opens</option>
          <option value="close">When the project closes</option>
        </select>
      </label>
      <label className="field">
        <span>Backups to keep</span>
        <input
          type="number"
          min={1}
          max={50}
          aria-label="Backups to keep"
          value={settings.keep}
          onChange={(event) => setSettings({ ...settings, keep: Number(event.target.value) })}
          onBlur={() => void save(settings)}
        />
      </label>
      <p className="quiet">{settings.folder || "Beside the project"}</p>
      <div className="actions">
        <button
          className="ghost"
          type="button"
          onClick={() => {
            void (async () => {
              const folder = await (await projectApi()).pickDirectory();
              if (folder) await save({ ...settings, folder });
            })();
          }}
        >
          Choose backup folder
        </button>
        {settings.folder ? (
          <button
            className="texty"
            type="button"
            onClick={() => void save({ ...settings, folder: "" })}
          >
            Use the folder beside the project
          </button>
        ) : null}
      </div>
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
        <AutoBackup />
      </section>
    </div>
  );
}
