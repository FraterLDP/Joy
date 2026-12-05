import { JoyMark } from "@/components/JoyMark";
import { lastLine } from "@/data/focus";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

export function OpeningScreen() {
  const opening = useUi((state) => state.opening);
  const dismiss = useUi((state) => state.dismissOpening);
  const scene = useProject((state) => state.scene);
  const entries = useWorld((state) => state.bundle.entries);
  const maps = useWorld((state) => state.bundle.maps);
  if (!opening) return null;
  const people = entries.filter((entry) => entry.entryType === "character").slice(0, 3);
  const line = lastLine(scene?.body ?? "");
  return (
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="opening-title">
      <div className="welcome-card">
        <JoyMark size={40} className="opening-mark" />
        <p className="kind">Welcome back</p>
        <h2 id="opening-title">{maps[0]?.title ?? "No map yet"}</h2>
        <p>
          {people.length ? people.map((person) => person.title).join(", ") : "No characters yet."}
        </p>
        <p className="last-line">{line || "The page is still blank."}</p>
        <button className="primary" type="button" onClick={dismiss}>
          Continue
        </button>
      </div>
    </div>
  );
}
