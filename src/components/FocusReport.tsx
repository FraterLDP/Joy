import { fieldsFor } from "@/data/templates";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

export function FocusReport() {
  const report = useUi((state) => state.report);
  const dismiss = useUi((state) => state.dismissReport);
  const saveEntry = useWorld((state) => state.saveEntry);
  const templates = useWorld((state) => state.bundle.templates);
  if (!report) return null;
  return (
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="focus-report-title">
      <div className="welcome-card">
        <p className="kind">Focus ended</p>
        <h2 id="focus-report-title">{report.words} words this sitting</h2>
        {report.names.length ? (
          <>
            <p>These names kept returning: {report.names.join(", ")}.</p>
            <button
              className="primary"
              type="button"
              onClick={() => {
                const now = new Date().toISOString();
                for (const name of report.names) {
                  void saveEntry({
                    id: crypto.randomUUID(),
                    entryType: "character",
                    title: name,
                    aliases: [],
                    tags: [],
                    secret: false,
                    spoilerLevel: 0,
                    fields: fieldsFor("character", templates),
                    progressions: [],
                    links: [],
                    body: "",
                    created: now,
                    updated: now,
                  });
                }
                dismiss();
              }}
            >
              Add them to the bible
            </button>
          </>
        ) : (
          <p className="quiet">No new names asked for a card.</p>
        )}
        <button className="ghost" type="button" onClick={dismiss}>
          Keep writing
        </button>
      </div>
    </div>
  );
}
