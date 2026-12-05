import { useState, type ReactNode } from "react";
import type { Features } from "@/data/types";
import { useProject } from "@/state/project";
import type { Section } from "@/state/ui";
import { useWorld } from "@/state/world";
import { BinderTree } from "./Binder";
import {
  IconBrainstorm,
  IconCompose,
  IconPlot,
  IconSearch,
  IconSettings,
  IconSidebar,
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
  const [query, setQuery] = useState("");
  const items: { id: Section; label: string; text: string; icon: ReactNode; show: boolean }[] = [
    { id: "composition", label: "Composition", text: "Write", icon: <IconCompose />, show: true },
    { id: "plot", label: "Plot", text: "Plot", icon: <IconPlot />, show: features.plot },
    { id: "world", label: "World", text: "World", icon: <IconWorld />, show: features.world },
    {
      id: "brainstorm",
      label: "Brainstorm",
      text: "Brainstorm",
      icon: <IconBrainstorm />,
      show: features.brainstorm,
    },
  ];

  return (
    <nav className="sidebar" aria-label="Sections">
      <div className="sidebar-project" title={name}>
        <span className="project-mark" aria-hidden="true">
          {name.trim().charAt(0).toUpperCase() || "J"}
        </span>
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
          </button>
        ))}
      <div className="sidebar-scroll">
        {query.trim() ? (
          <>
            <p className="sidebar-label">Results</p>
            <ul className="search-hits">
              {hits.length === 0 ? <li className="quiet">Nothing matched.</li> : null}
              {hits.map((hit) => (
                <li key={hit.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (hit.kind !== "scene") return;
                      void selectScene(hit.id);
                      onSection("composition");
                    }}
                  >
                    <strong>{hit.title}</strong>
                    <span className="quiet">{hit.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : section === "composition" ? (
          <BinderTree />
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
