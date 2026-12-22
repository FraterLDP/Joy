import { aiAvailable } from "@joy/ai";
import { useProject } from "@/state/project";

/** True only when this edition has AI and the writer has turned it on for the open book. */
export function useAiOn(): boolean {
  const ai = useProject((state) => state.opened?.manifest.ai);
  return aiAvailable() && Boolean(ai) && ai?.privacy !== "off" && !ai?.sanctuary;
}
