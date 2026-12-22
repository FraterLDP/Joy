import { useState, type ReactNode } from "react";
import { aiAvailable } from "@joy/ai";
import type { Features } from "@/data/types";
import { useForm } from "@/state/form";
import { useLibrary } from "@/state/library";
import { useProject } from "@/state/project";
import type { Section } from "@/state/ui";
import { useWorld } from "@/state/world";
import { BinderTree } from "./Binder";
import { Collections } from "./Collections";
import { ReplaceReview } from "./ReplaceReview";
import { JoyMark } from "@/components/JoyMark";
import {
  IconBrainstorm,
  IconCompose,
  IconLibrary,
  IconPlot,
  IconDesign,
  IconPublish,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconSlate,
  IconWorld,
} from "./Icons";

export const SEARCH_ID = "joy-search";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function Sidebar({
  section,
  features,
  locked,
  onSection,
  onToggle,
}: {
  section: Section;
  features: Features;
  locked: (section: Section) => boolean;
  onSection: (section: Section) => void;
  onToggle: () => void;
}) {
  const name = useProject((state) => state.opened?.manifest.name ?? "");
  const hits = useProject((state) => state.hits);
  const search = useProject((state) => state.search);
  const clearSearch = useProject((state) => state.clearSearch);
  const selectScene = useProject((state) => state.selectScene);
  const entryCount = useWorld((state) => state.bundle.entries.length);
  const libraryCount = useLibrary((state) => state.docs.length);
  const selectLibraryDoc = useLibrary((state) => state.select);
  const [query, setQuery] = useState("");
  const script = useForm().id === "script";
  const items: { id: Section; label: string; text: string; icon: ReactNode; show: boolean }[] = [
    { id: "composition", label: "Composition", text: "Write", icon: <IconCompose />, show: true },
    { id: "slate", label: "Blank Slate", text: "Blank Slate", icon: <IconSlate />, show: true },
    { id: "plot", label: "Plot", text: "Plot", icon: <IconPlot />, show: features.plot },
    { id: "world", label: "World", text: "World", icon: <IconWorld />, show: features.world },
    { id: "library", label: "Library", text: "Library", icon: <IconLibrary />, show: true },
    {
      id: "design",
      label: "Page Design",
      text: "Page Design",
      icon: <IconDesign />,
      show: !script,
    },
    { id: "publish", label: "Publish", text: "Publish", icon: <IconPublish />, show: true },
    {
      id: "brainstorm",
      label: "Brainstorm",
      text: "Brainstorm",
      icon: <IconBrainstorm />,
      show: aiAvailable() && features.brainstorm,
    },
  ];

  return (
    <nav className="sidebar" aria-label="Sections">
      <div className="sidebar-project" title={name}>
        <JoyMark size={22} />
        <span>{name}</span>
      </div>
      <div className="sidebar-search">
        <IconSearch />
        <input
          id={SEARCH_ID}
          type="search"
          aria-label="Search"
          aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}
          placeholder="Search or jump"
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            setQuery(value);
            if (value.trim()) void search(value);
            else clearSearch();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query) {
              setQuery("");
              clearSearch();
            }
          }}
        />
        {query ? null : <kbd aria-hidden="true">{isMac ? "⌘ K" : "Ctrl K"}</kbd>}
      </div>
      {items
        .filter((item) => item.show)
        .map((item) => (
          <button
            key={item.id}
            className="nav-item"
            type="button"
            aria-label={item.label}
            title={item.label === item.text ? undefined : item.label}
            aria-current={section === item.id ? "page" : undefined}
            disabled={locked(item.id)}
            onClick={() => onSection(item.id)}
          >
            {item.icon}
            {item.text}
            {item.id === "world" ? (
              <span className="count" aria-hidden="true">
                {entryCount}
              </span>
            ) : null}
            {item.id === "library" ? (
              <span className="count" aria-hidden="true">
                {libraryCount}
              </span>
            ) : null}
          </button>
        ))}
      <div className="sidebar-scroll">
        {query.trim() ? (
          <>
            <p className="sidebar-label">Results</p>
            <Collections query={query} onSaved={() => setQuery("")} />
            <ul className="search-hits">
              {hits.length === 0 ? <li className="quiet">Nothing matched.</li> : null}
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (hit.kind === "library") {
                        selectLibraryDoc(hit.id);
                        onSection("library");
                        return;
                      }
                      if (hit.kind !== "scene") return;
                      void selectScene(hit.id);
                      onSection("composition");
                    }}
                  >
                    <span className="search-hit-head">
                      <strong>{hit.title}</strong>
                      {hit.label ? <span className="hit-label">{hit.label}</span> : null}
                    </span>
                    <span className="quiet">{hit.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : section === "composition" ? (
          <>
            <ReplaceReview />
            <BinderTree />
            <Collections />
          </>
        ) : null}
      </div>
      <div className="sidebar-foot">
        <button
          className="nav-item"
          type="button"
          aria-label="Settings"
          aria-current={section === "settings" ? "page" : undefined}
          disabled={locked("settings")}
          onClick={() => onSection("settings")}
        >
          <IconSettings />
          Settings
        </button>
        <button
          className="icon-button"
          type="button"
          aria-label="Hide the sidebar"
          title={`Hide the sidebar (${isMac ? "⌘" : "Ctrl"} \\)`}
          onClick={onToggle}
        >
          <IconSidebar />
        </button>
      </div>
    </nav>
  );
}
