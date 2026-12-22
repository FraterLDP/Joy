import { useEffect } from "react";
import { openRecord } from "@/state/aiRecord";
import { useProject } from "@/state/project";
import { useSuggestions } from "@/state/suggestions";

const POLL_MS = 3000;

/**
 * Keeps the suggestion list current while a project is open: the connector adds to
 * it from Claude Desktop while Joy is running.
 */
export function useSuggestionWatch() {
  const path = useProject((state) => state.opened?.path);
  useEffect(() => {
    if (!path) return;
    const store = useSuggestions.getState();
    void openRecord(path);
    void store.load(path);
    const refresh = () => {
      if (document.visibilityState === "visible") void useSuggestions.getState().refresh();
    };
    const timer = window.setInterval(refresh, POLL_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [path]);
}
