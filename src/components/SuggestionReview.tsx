import { useEffect, useState } from "react";
import {
  emptySuggestions,
  openSuggestions,
  reviewSuggestion,
  type Suggestion,
  type SuggestionFile,
} from "@/data/suggestions";
import { fieldsFor } from "@/data/templates";
import { countWords } from "@/data/words";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

export function SuggestionReview() {
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const saveScene = useProject((state) => state.saveScene);
  const saveEntry = useWorld((state) => state.saveEntry);
  const templates = useWorld((state) => state.bundle.templates);
  const [file, setFile] = useState<SuggestionFile>(emptySuggestions());
  const [note, setNote] = useState("");
  const path = opened?.path;

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    void projectApi().then(async (api) => {
      const loaded = await api.loadSuggestions(path);
      if (!cancelled) setFile(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!opened) return null;
  const project = opened;
  const waiting = openSuggestions(file);
  const reviewed = file.items.length - waiting.length;

  async function settle(item: Suggestion, status: "accepted" | "rejected") {
    const projectPath = project.path;
    if (status === "accepted" && item.kind === "canon") {
      const now = new Date().toISOString();
      await saveEntry({
        id: crypto.randomUUID(),
        entryType: "lore",
        title: item.title || "Suggestion",
        aliases: [],
        tags: ["suggestion"],
        secret: false,
        spoilerLevel: 0,
        fields: fieldsFor("lore", templates),
        progressions: [],
        links: [],
        body: item.body,
        created: now,
        updated: now,
      });
    }
    if (status === "accepted" && item.kind === "note") {
      if (!scene) {
        setNote("Open a scene, then accept the margin note.");
        return;
      }
      const now = new Date().toISOString();
      await saveScene(scene.id, scene.body, countWords(scene.body), scene.yjsBase64, [
        ...scene.notes,
        {
          id: crypto.randomUUID(),
          quote: item.title || "A suggestion",
          body: item.body,
          created: now,
        },
      ]);
    }
    const next = reviewSuggestion(file, item.id, status);
    setFile(next);
    await (await projectApi()).writeSuggestions(projectPath, next);
    setNote(status === "accepted" ? "Accepted." : "Set aside.");
  }

  return (
    <section>
      <h2>Suggestions</h2>
      <p className="quiet">
        The connector can propose a canon entry or a margin note. Nothing changes until you accept
        it.
      </p>
      {waiting.length === 0 ? <p>No suggestions waiting.</p> : null}
      <ul className="recent">
        {waiting.map((item) => (
          <li key={item.id}>
            <p className="kind">{item.kind === "note" ? "Margin note" : "Canon"}</p>
            <strong>{item.title || "Untitled"}</strong>
            <p>{item.body}</p>
            <div className="actions">
              <button
                className="primary"
                type="button"
                onClick={() => void settle(item, "accepted")}
              >
                Accept
              </button>
              <button className="ghost" type="button" onClick={() => void settle(item, "rejected")}>
                Reject
              </button>
            </div>
          </li>
        ))}
      </ul>
      {reviewed > 0 ? <p className="quiet">{reviewed} already reviewed.</p> : null}
      {note ? <p className="quiet">{note}</p> : null}
    </section>
  );
}
