import { useState } from "react";
import { aiAvailable } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { defaultProjectAi } from "@/data/types";
import type { NewName } from "@/data/extract";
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
          <NewNames
            names={report.names}
            onAdd={(chosen) => {
              const now = new Date().toISOString();
              for (const { name, entryType } of chosen) {
                void saveEntry({
                  id: crypto.randomUUID(),
                  entryType,
                  title: name,
                  aliases: [],
                  tags: [],
                  secret: false,
                  spoilerLevel: 0,
                  fields: fieldsFor(entryType, templates),
                  progressions: [],
                  links: [],
                  body: "",
                  created: now,
                  updated: now,
                });
              }
              dismiss();
            }}
          />
        ) : (
          <p className="quiet">No new names asked for a card.</p>
        )}
        {aiAvailable() && !ai.sanctuary && ai.privacy !== "off" ? (
          <AskBox
            label="Ask what is new"
            purpose="Focus wrap-up"
            question="List new people, places, and open threads as suggestions. Do not write them into the scene."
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

/** Nothing is ticked at first: the writer says which of these are really names. */
function NewNames({ names, onAdd }: { names: NewName[]; onAdd: (chosen: NewName[]) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [types, setTypes] = useState<Record<string, NewName["entryType"]>>({});
  const chosen = names
    .filter((item) => ticked.includes(item.name))
    .map((item) => ({ ...item, entryType: types[item.name] ?? item.entryType }));
  return (
    <>
      <p>These may be new names. Tick any you want a card for.</p>
      <ul className="new-names">
        {names.map((item) => (
          <li key={item.name}>
            <label>
              <input
                type="checkbox"
                checked={ticked.includes(item.name)}
                onChange={(event) =>
                  setTicked((current) =>
                    event.target.checked
                      ? [...current, item.name]
                      : current.filter((name) => name !== item.name),
                  )
                }
              />
              {item.name}
            </label>
            <select
              aria-label={`Card type for ${item.name}`}
              value={types[item.name] ?? item.entryType}
              onChange={(event) =>
                setTypes((current) => ({
                  ...current,
                  [item.name]: event.target.value as NewName["entryType"],
                }))
              }
            >
              <option value="character">Character</option>
              <option value="place">Place</option>
            </select>
          </li>
        ))}
      </ul>
      <button
        className="primary"
        type="button"
        disabled={chosen.length === 0}
        onClick={() => onAdd(chosen)}
      >
        {chosen.length === 1 ? "Add 1 card" : `Add ${chosen.length || ""} cards`.replace("  ", " ")}
      </button>
    </>
  );
}
