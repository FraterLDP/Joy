import { useEffect } from "react";
import { AiBackground, aiAvailable } from "@joy/ai";
import { FocusBar } from "@/components/FocusBar";
import { FocusReport } from "@/components/FocusReport";
import { OpeningScreen } from "@/components/OpeningScreen";
import { Phone } from "@/mobile/Phone";
import { usePhone } from "@/mobile/platform";
import { PhoneWelcome } from "@/mobile/PhoneWelcome";
import { Composition } from "@/components/Composition";
import { SettingsView } from "@/components/SettingsView";
import { useSuggestionWatch } from "@/state/suggestionWatch";
import { SEARCH_ID, Sidebar } from "@/components/Sidebar";
import { Desk } from "@/components/TopBar";
import { Welcome } from "@/components/Welcome";
import { BrainstormPanel } from "@/modules/brainstorm/BrainstormPanel";
import { LibraryView } from "@/modules/library/LibraryView";
import { SlateView } from "@/modules/slate/SlateView";
import { DesignView } from "@/modules/publish/DesignView";
import { PublishView } from "@/modules/publish/PublishView";
import { PlotView } from "@/modules/plot/PlotView";
import { WorldView } from "@/modules/world/WorldView";
import { useCanonFill } from "@/state/canonFill";
import { prepareToClose } from "@/state/closeWindow";
import { useLibrary } from "@/state/library";
import { watchLibraryDrive } from "@/state/libraryDrive";
import { usePlotFill } from "@/state/plotFill";
import { watchOtherComputers } from "@/state/otherComputers";
import { useDrive, watchDrive } from "@/state/drive";
import { useProject } from "@/state/project";
import { useSlate } from "@/state/slate";
import { applyWritingFont } from "@/data/writingFont";
import { applyTheme, useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

export function App() {
  const phone = usePhone();
  useEffect(() => {
    document.documentElement.classList.toggle("phone-surface", phone);
    return () => document.documentElement.classList.remove("phone-surface");
  }, [phone]);
  const hydrate = useUi((state) => state.hydrate);
  const theme = useUi((state) => state.theme);
  const writingFont = useUi((state) => state.writingFont);
  const writingSize = useUi((state) => state.writingSize);
  const railHidden = useUi((state) => state.railHidden);
  const section = useUi((state) => state.section);
  const setSection = useUi((state) => state.setSection);
  const focus = useUi((state) => state.focus);
  const toggleRail = useUi((state) => state.toggleRail);
  const opened = useProject((state) => state.opened);
  const error = useProject((state) => state.error);
  const dismissNotice = useProject((state) => state.dismissNotice);
  const loadRecent = useProject((state) => state.loadRecent);
  const features = opened?.manifest.features;
  const projectPath = opened?.path;

  useEffect(() => {
    if (projectPath) {
      void useWorld.getState().load(projectPath);
      const library = useLibrary.getState().load(projectPath);
      void useSlate.getState().load(projectPath);
      void useCanonFill.getState().load(projectPath);
      void usePlotFill.getState().load(projectPath);
      let stop: (() => void) | undefined;
      let left = false;
      void library.then(() => {
        if (!left) stop = watchLibraryDrive();
      });
      return () => {
        left = true;
        stop?.();
      };
    }
  }, [projectPath]);

  useEffect(() => (projectPath ? watchDrive(projectPath) : undefined), [projectPath]);
  useEffect(() => {
    if (!projectPath) void useDrive.getState().load();
  }, [projectPath]);

  useEffect(() => (projectPath ? watchOtherComputers(projectPath) : undefined), [projectPath]);

  useEffect(() => {
    if (!projectPath) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const unlisten = await getCurrentWindow().onCloseRequested(async (event) => {
          if (!(await prepareToClose())) event.preventDefault();
        });
        if (cancelled) unlisten();
        else stop = unlisten;
      } catch {
        stop = undefined;
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [projectPath]);
  useSuggestionWatch();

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
    applyWritingFont(writingFont, writingSize);
  }, [writingFont, writingSize]);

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
    if (section === "brainstorm" && !(aiAvailable() && features.brainstorm))
      setSection("composition");
  }, [features, section, setSection]);

  if (!opened || !features) return phone ? <PhoneWelcome /> : <Welcome />;
  if (phone) return <Phone />;
  // A sitting at the page has nothing else on the screen.
  const quiet = focus !== null && focus.mode !== "worldbuilding";

  return (
    <div className={focus ? `app-shell focus-lock focus-${focus.mode}` : "app-shell"}>
      <AiBackground />
      {quiet ? null : railHidden ? (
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
      <main className="main-pane">
        <FocusBar />
        {error ? (
          <p className="banner" role="alert">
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
        {section === "composition" ? <Composition /> : null}
        {section === "slate" ? <SlateView /> : null}
        {section === "plot" ? <PlotView /> : null}
        {section === "world" ? <WorldView /> : null}
        {section === "library" ? <LibraryView /> : null}
        {section === "design" ? <DesignView /> : null}
        {section === "publish" ? <PublishView /> : null}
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
      </main>
      <OpeningScreen />
      <FocusReport />
    </div>
  );
}
