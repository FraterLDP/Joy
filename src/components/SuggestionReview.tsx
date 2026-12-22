import { openSuggestions } from "@/data/suggestions";
import { useProject } from "@/state/project";
import { useSuggestions } from "@/state/suggestions";
import { SuggestionCard } from "./SuggestionCards";

export function SuggestionReview() {
  const opened = useProject((state) => state.opened);
  const file = useSuggestions((state) => state.file);
  const note = useSuggestions((state) => state.note);
  if (!opened) return null;
  const waiting = openSuggestions(file);
  const reviewed = file.items.length - waiting.length;

  return (
    <section>
      <h2>Suggestions</h2>
      <p className="quiet">
        Claude, working through the connector, can suggest revisions, new scenes, canon entries,
        margin notes, plot cards and timeline events. Edits you ask for in chat wait here too.
        Nothing changes until you accept it, and an accepted revision keeps a snapshot of the
        earlier text.
      </p>
      {waiting.length === 0 ? <p>No suggestions waiting.</p> : null}
      <div className="suggestion-list">
        {waiting.map((item) => (
          <SuggestionCard key={item.id} item={item} />
        ))}
      </div>
      {reviewed > 0 ? <p className="quiet">{reviewed} already reviewed.</p> : null}
      {note ? (
        <p className="quiet" role="status">
          {note}
        </p>
      ) : null}
    </section>
  );
}
