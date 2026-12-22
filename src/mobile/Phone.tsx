import { useEffect, useState } from "react";
import { Composition } from "@/components/Composition";
import { FocusBar, FocusControl } from "@/components/FocusBar";
import { FocusReport } from "@/components/FocusReport";
import { IconCompose, IconSearch, IconSettings, IconSidebar, IconWorld } from "@/components/Icons";
import { SettingsView } from "@/components/SettingsView";
import { WorldView } from "@/modules/world/WorldView";
import { flushEditor } from "@/state/editorBridge";
import { settleSaves, useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { Book } from "./Book";

const TABS = [
  { name: "Write", Icon: IconCompose },
  { name: "Book", Icon: IconSidebar },
  { name: "World", Icon: IconWorld },
  { name: "Search", Icon: IconSearch },
  { name: "More", Icon: IconSettings },
] as const;
type Tab = (typeof TABS)[number]["name"];

/** The phone's five tabs. The page, the wiki and the settings are the ones the computer uses. */
export function Phone() {
  const { opened, error, dismissNotice } = useProject();
  const focus = useUi((state) => state.focus);
  const section = useUi((state) => state.section);
  /** Book, Search or More. Write and World follow the section, so links to them still work. */
  const [panel, setPanel] = useState<Exclude<Tab, "Write" | "World"> | null>(null);
  const world = section === "world";
  const tab: Tab = focus ? "Write" : (panel ?? (world ? "World" : "Write"));

  useEffect(() => {
    // Phones stop an app soon after it leaves the screen, so the last words are saved first.
    const leave = () => {
      if (document.visibilityState === "hidden") void flushEditor();
    };
    document.addEventListener("visibilitychange", leave);
    return () => document.removeEventListener("visibilitychange", leave);
  }, []);

  if (!opened) return null;
  const features = opened.manifest.features;

  async function go(next: Tab) {
    await flushEditor();
    await settleSaves();
    // An unsaved page stays on the screen, with the reason above it.
    if (useProject.getState().saveState === "dirty") return;
    if (next === "World") useWorld.setState({ entryId: null });
    if (next === "World" || next === "Write") {
      useUi.getState().setSection(next === "World" ? "world" : "composition");
      setPanel(null);
    } else setPanel(next);
  }

  return (
    <div className="phone-shell">
      <FocusBar />
      {error ? (
        <p role="alert" className="banner">
          {error}
        </p>
      ) : null}
      {opened.notices?.map((notice) => (
        <div className="banner notice" role="status" key={notice}>
          <p>{notice}</p>
          <button className="texty" type="button" onClick={() => dismissNotice(notice)}>
            OK
          </button>
        </div>
      ))}
      {tab === "Write" ? (
        <Composition onBook={() => void go("Book")} />
      ) : tab === "World" ? (
        <WorldView />
      ) : (
        <main className="phone-panel" key={tab}>
          {tab === "Book" ? (
            <Book write={() => void go("Write")} />
          ) : tab === "Search" ? (
            <Search go={(next) => void go(next)} />
          ) : (
            <More write={() => void go("Write")} />
          )}
        </main>
      )}
      <nav className="phone-tabs" aria-label="Sections">
        {TABS.filter(({ name }) => name !== "World" || features.world).map(({ name, Icon }) => (
          <button
            key={name}
            type="button"
            disabled={focus !== null && name !== "Write"}
            aria-current={name === tab ? "page" : undefined}
            onClick={() => void go(name)}
          >
            <Icon />
            {name}
          </button>
        ))}
      </nav>
      <FocusReport />
    </div>
  );
}

function Search({ go }: { go: (tab: Tab) => void }) {
  const { opened, hits, search, clearSearch, selectScene } = useProject();
  const [query, setQuery] = useState("");
  // Library pages have no place on the phone yet.
  const shown = hits.filter((hit) => ["scene", "note", "canon"].includes(hit.kind));
  return (
    <>
      <h1>Search</h1>
      <input
        type="search"
        aria-label="Search project"
        placeholder="Search this project"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          if (event.target.value.trim()) void search(event.target.value);
          else clearSearch();
        }}
      />
      {query.trim() && shown.length === 0 ? <p className="quiet">Nothing found.</p> : null}
      {shown.map((hit) => (
        <button
          className="phone-hit"
          type="button"
          key={hit.id}
          onClick={async () => {
            if (hit.kind === "canon") {
              if (!opened?.manifest.features.world) return;
              go("World");
              useWorld.getState().openEntry(hit.id);
              return;
            }
            await selectScene(hit.kind === "note" ? (hit.parentId ?? hit.id) : hit.id);
            go("Write");
          }}
        >
          <strong>{hit.title}</strong>
          <span>{hit.snippet}</span>
        </button>
      ))}
    </>
  );
}

function More({ write }: { write: () => void }) {
  const { opened, scene, takeSnapshot, openCompare, closeProject } = useProject();
  const [page, setPage] = useState<"" | "Settings" | "Versions">("");
  const features = opened?.manifest.features;
  if (page) {
    return (
      <>
        <button className="texty" type="button" onClick={() => setPage("")}>
          ← More
        </button>
        {page === "Settings" ? (
          <SettingsView phone />
        ) : (
          <>
            <h1>Versions</h1>
            {scene ? (
              <button type="button" onClick={() => void takeSnapshot("Snapshot")}>
                Save a copy of this scene
              </button>
            ) : null}
            {scene?.snapshots.length ? null : <p className="quiet">No copies of this scene yet.</p>}
            {scene?.snapshots.map((snapshot) => (
              <button
                key={snapshot.id}
                type="button"
                onClick={async () => {
                  await openCompare(snapshot.id);
                  write();
                }}
              >
                {snapshot.label}
                <span className="quiet">
                  {snapshot.wordCount} words · {snapshot.created.slice(0, 16).replace("T", " ")}
                </span>
              </button>
            ))}
          </>
        )}
      </>
    );
  }
  return (
    <>
      <h1>More</h1>
      {features?.focusMode ? <FocusControl variant="ghost" onBegin={write} /> : null}
      {features?.snapshots ? (
        <button type="button" onClick={() => setPage("Versions")}>
          Versions
        </button>
      ) : null}
      <button type="button" onClick={() => setPage("Settings")}>
        Settings
      </button>
      <button type="button" onClick={() => void closeProject()}>
        Switch project
      </button>
      <p className="quiet">
        Plot, maps, timelines, the library, import and export are in Joy on your computer.
      </p>
    </>
  );
}
