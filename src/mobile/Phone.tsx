import { useState } from "react";
import { Composition } from "@/components/Composition";
import { FocusBar, FocusControl } from "@/components/FocusBar";
import { FocusReport } from "@/components/FocusReport";
import { SettingsView } from "@/components/SettingsView";
import { IconCompose, IconSidebar, IconWorld, IconSearch, IconSettings } from "@/components/Icons";
import { WorldView } from "@/modules/world/WorldView";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";
import { useUi } from "@/state/ui";
import { Conflicts } from "./Conflicts";
import { flushWriting } from "./flush";
import { Book } from "./Book";

const tabs = {
  Write: IconCompose,
  Book: IconSidebar,
  World: IconWorld,
  Search: IconSearch,
  More: IconSettings,
};
type Tab = keyof typeof tabs;
export function Phone() {
  const [tab, setTab] = useState<Tab>("Write");
  const [page, setPage] = useState("");
  const [query, setQuery] = useState("");
  const project = useProject();
  const focus = useUi((s) => s.focus);
  const features = project.opened?.manifest.features;
  async function go(next: Tab) {
    if (tab === "Write") {
      await flushWriting();
      if (useProject.getState().saveState === "dirty") return;
    }
    setPage("");
    setTab(next);
    if (next === "World") useWorld.setState({ entryId: null, tab: "wiki" });
  }
  async function goToMention() {
    await flushWriting();
    if (useProject.getState().saveState !== "dirty") setTab("World");
  }
  if (!features) return null;
  return (
    <main className="phone-shell">
      <FocusBar />
      <Conflicts path={project.opened!.path} />
      {project.error && (
        <p role="alert" className="banner">
          {project.error}
        </p>
      )}
      {tab === "Write" ? (
        <Composition
          onBook={() => go("Book")}
          onWorld={() => {
            void goToMention();
          }}
        />
      ) : tab === "World" && features.world ? (
        <WorldView />
      ) : (
        <section className="phone-panel" key={tab + page}>
          {tab === "Book" ? (
            <Book write={() => go("Write")} />
          ) : tab === "Search" ? (
            <>
              <h1>Search</h1>
              <input
                type="search"
                aria-label="Search project"
                placeholder="Search this project"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (e.target.value.trim()) void project.search(e.target.value);
                  else project.clearSearch();
                }}
              />
              {project.hits.map((hit) => (
                <button
                  className="phone-hit"
                  key={hit.id}
                  onClick={async () => {
                    if (hit.kind === "scene" || hit.kind === "note") {
                      await project.selectScene(
                        hit.kind === "note" ? (hit.parentId ?? hit.id) : hit.id,
                      );
                      go("Write");
                    } else if (features.world) {
                      useWorld.getState().openEntry(hit.id);
                      setTab("World");
                    }
                  }}
                >
                  <strong>{hit.title}</strong>
                  <span>{hit.snippet}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              {page && (
                <button className="texty" onClick={() => setPage("")}>
                  ← More
                </button>
              )}
              {page === "Settings" ? (
                <SettingsView phone />
              ) : page === "Versions" ? (
                <>
                  <h1>Versions</h1>
                  <button onClick={() => void project.takeSnapshot("Snapshot")}>
                    Snapshot scene
                  </button>
                  {project.scene?.snapshots.map((s) => (
                    <button
                      key={s.id}
                      onClick={async () => {
                        await project.openCompare(s.id);
                        go("Write");
                      }}
                    >
                      {s.label} · Compare
                    </button>
                  ))}
                </>
              ) : page ? (
                <p className="quiet">
                  Open {page === "Plot" ? "the plot board" : page.toLowerCase()} on your computer.
                </p>
              ) : (
                <>
                  <h1>More</h1>
                  {[
                    "Settings",
                    ...(features.snapshots ? ["Versions"] : []),
                    "Plot",
                    "Maps",
                    "Timelines",
                    "Bonds",
                    "Import",
                    "Export",
                    "Continuity",
                    "Updates",
                  ].map((label) => (
                    <button key={label} onClick={() => setPage(label)}>
                      {label}
                    </button>
                  ))}
                  {features.focusMode && (
                    <FocusControl variant="ghost" onBegin={() => go("Write")} />
                  )}
                  <button
                    onClick={() =>
                      useProject.setState({ opened: null, scene: null, compare: null, hits: [] })
                    }
                  >
                    Switch project
                  </button>
                </>
              )}
            </>
          )}
        </section>
      )}
      <nav className="phone-tabs" aria-label="Sections">
        {(Object.keys(tabs) as Tab[])
          .filter((t) => t !== "World" || features.world)
          .map((t) => {
            const Icon = tabs[t];
            return (
              <button
                key={t}
                disabled={!!focus && t !== "Write"}
                aria-current={t === tab ? "page" : undefined}
                onClick={() => go(t)}
              >
                <Icon />
                {t}
              </button>
            );
          })}
      </nav>
      <FocusReport />
    </main>
  );
}
