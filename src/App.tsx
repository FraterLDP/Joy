import { useEffect } from "react";
import { FocusBar } from "@/components/FocusBar";
import { FocusReport } from "@/components/FocusReport";
import { OpeningScreen } from "@/components/OpeningScreen";
import { Composition } from "@/components/Composition";
import { SettingsView } from "@/components/SettingsView";
import { SEARCH_ID, Sidebar } from "@/components/Sidebar";
import { Desk } from "@/components/TopBar";
import { Welcome } from "@/components/Welcome";
import { BrainstormPanel } from "@/modules/brainstorm/BrainstormPanel";
import { PlotView } from "@/modules/plot/PlotView";
import { WorldView } from "@/modules/world/WorldView";
import { useProject } from "@/state/project";
import { applyTheme, useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

import { Conflicts } from "@/mobile/Conflicts";
import { Phone } from "./mobile/Phone";
import { usePhone } from "./mobile/platform";

export function App() {
  const phone = usePhone();
  useEffect(() => {
    document.documentElement.classList.toggle("phone-surface", phone);
    return () => document.documentElement.classList.remove("phone-surface");
  }, [phone]);
  const hydrate = useUi((state) => state.hydrate);
  const theme = useUi((state) => state.theme);
  const railHidden = useUi((state) => state.railHidden);
  const section = useUi((state) => state.section);
  const setSection = useUi((state) => state.setSection);
  const focus = useUi((state) => state.focus);
  const toggleRail = useUi((state) => state.toggleRail);
  const opened = useProject((state) => state.opened);
  const error = useProject((state) => state.error);
  const loadRecent = useProject((state) => state.loadRecent);
  const features = opened?.manifest.features;
  const projectPath = opened?.path;

  useEffect(() => {
    if (projectPath) void useWorld.getState().load(projectPath);
  }, [projectPath]);

  useEffect(() => {
    // The first-run wizard's Import choice opens the import panel, which lives in Settings.
    if (projectPath && sessionStorage.getItem("joy-open-import") === "1") setSection("settings");
  }, [projectPath, setSection]);

  useEffect(() => {
    hydrate();
    void loadRecent();
  }, [hydrate, loadRecent]);

  useEffect(() => {
    applyTheme(theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(theme);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "\\") {
        event.preventDefault();
        toggleRail();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === ",") {
        event.preventDefault();
        setSection("settings");
      }
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        const focusSearch = () => {
          const search = document.getElementById(SEARCH_ID);
          if (!(search instanceof HTMLInputElement)) return false;
          search.focus();
          search.select();
          return true;
        };
        // When the sidebar is hidden, show it first and focus once it has drawn.
        if (!focusSearch()) {
          if (useUi.getState().railHidden) toggleRail();
          window.requestAnimationFrame(() => void focusSearch());
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setSection, toggleRail]);

  useEffect(() => {
    if (!features) return;
    if (section === "plot" && !features.plot) setSection("composition");
    if (section === "world" && !features.world) setSection("composition");
    if (section === "brainstorm" && !features.brainstorm) setSection("composition");
  }, [features, section, setSection]);

  if (!opened || !features) return <Welcome phone={phone} />;
  if (phone) return <Phone />;

  return (
    <div className={focus ? "app-shell focus-lock" : "app-shell"}>
      {railHidden ? (
        <button
          className="rail-reveal"
          type="button"
          aria-label="Show the sidebar"
          title="Show the sidebar"
          onClick={toggleRail}
        >
          Show
        </button>
      ) : (
        <Sidebar
          section={section}
          features={features}
          locked={(id) =>
            focus ? (focus.mode === "worldbuilding" ? id !== "world" : id !== "composition") : false
          }
          onSection={setSection}
          onToggle={toggleRail}
        />
      )}
      <div className="main-pane">
        <Conflicts path={opened.path} />
        <FocusBar />
        {error ? (
          <p className="banner" role="alert">
            {error}
          </p>
        ) : null}
        {section === "composition" ? <Composition /> : null}
        {section === "plot" ? <PlotView /> : null}
        {section === "world" ? <WorldView /> : null}
        {section === "brainstorm" ? (
          <Desk title="Brainstorm">
            <BrainstormPanel />
          </Desk>
        ) : null}
        {section === "settings" ? (
          <Desk title="Settings">
            <SettingsView />
          </Desk>
        ) : null}
      </div>
      <OpeningScreen />
      <FocusReport />
    </div>
  );
}
