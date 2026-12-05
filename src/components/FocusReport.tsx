import { aiAvailable } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { defaultProjectAi } from "@/data/types";
import { fieldsFor } from "@/data/templates";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";

export function FocusReport() {
  const report = useUi((state) => state.report);
  const dismiss = useUi((state) => state.dismissReport);
  const saveEntry = useWorld((state) => state.saveEntry);
  const templates = useWorld((state) => state.bundle.templates);
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const entries = useWorld((state) => state.bundle.entries);
  const ai = opened?.manifest.ai ?? defaultProjectAi();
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
        {aiAvailable() && !ai.sanctuary && ai.privacy !== "off" ? (
          <AskBox
            label="Ask what is new"
            purpose="Focus wrap-up"
            question="List new people, places, and open threads as suggestions. Do not write them into the scene."
            ai={ai}
            source={{
              entries: entries.map((entry) => ({
                id: entry.id,
                title: entry.title,
                entryType: entry.entryType,
                body: entry.body,
              })),
              scenes: scene ? [{ id: scene.id, title: "This sitting", body: scene.body }] : [],
            }}
            onAnswer={(text) => {
              const now = new Date().toISOString();
              void saveEntry({
                id: crypto.randomUUID(),
                entryType: "lore",
                title: "From this sitting",
                aliases: [],
                tags: ["suggestion"],
                secret: false,
                spoilerLevel: 0,
                fields: fieldsFor("lore", templates),
                progressions: [],
                links: [],
                body: text,
                created: now,
                updated: now,
              });
            }}
          />
        ) : null}
        <button className="ghost" type="button" onClick={dismiss}>
          Keep writing
        </button>
      </div>
    </div>
  );
}
