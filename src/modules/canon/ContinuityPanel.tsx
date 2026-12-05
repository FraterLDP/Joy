import { usePhone } from "@/mobile/platform";
import { useState } from "react";
import { aiAvailable } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { defaultProjectAi } from "@/data/types";
import type { ContinuityState } from "@/data/continuityState";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";
import { useContinuity } from "./useContinuity";

/** The expandable Continuity section in the right margin. Open while there are flags. */
export function ContinuityPanel() {
  const opened = useProject((state) => state.opened);
  const entries = useWorld((state) => state.bundle.entries);
  const prose = useWorld((state) => state.prose);
  const { enabled, state, open, save, mark } = useContinuity();
  const [expanded, setExpanded] = useState<boolean | null>(null);

  const sceneId = useProject((s) => s.scene?.id);
  const phone = usePhone();
  if (phone)
    return (
      <>
        {open
          .filter((i) => sceneId && i.sceneIds.includes(sceneId))
          .map((i) => (
            <p key={i.key} className="banner">
              {i.summary}
            </p>
          ))}
      </>
    );
  if (!opened || !enabled) return null;
  const isOpen = expanded ?? open.length > 0;

  return (
    <details
      className="continuity-panel margin-section"
      open={isOpen}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span>Continuity</span>
        {open.length > 0 ? (
          <span className="count">
            {open.length} {open.length === 1 ? "flag" : "flags"}
          </span>
        ) : null}
      </summary>
      <label className="form-row mode">
        <span>Mode</span>
        <select
          aria-label="Continuity mode"
          value={state.mode}
          onChange={(event) =>
            void save({ ...state, mode: event.target.value as ContinuityState["mode"] })
          }
        >
          <option value="warning">Warning</option>
          <option value="proactive">Proactive</option>
        </select>
      </label>
      {open.length === 0 ? <p className="quiet">No open contradictions.</p> : null}
      {aiAvailable() ? (
        <AskBox
          label={state.mode === "proactive" ? "Ask for a fix" : "Ask about these"}
          purpose={state.mode === "proactive" ? "Suggest a fix" : "Flag a contradiction"}
          question={
            state.mode === "proactive"
              ? `Suggest a fix the writer can accept or reject. Open issues: ${open.map((issue) => issue.summary).join(" ")}`
              : `Point at contradictions and name the canon entry. Do not rewrite the scene. Open issues: ${open.map((issue) => issue.summary).join(" ")}`
          }
          ai={opened.manifest.ai ?? defaultProjectAi()}
          source={{
            entries: entries.map((entry) => ({
              id: entry.id,
              title: entry.title,
              entryType: entry.entryType,
              body: entry.body,
            })),
            scenes: prose
              .filter((doc) => doc.kind === "scene")
              .map((doc) => ({ id: doc.id, title: doc.title, body: doc.body })),
          }}
        />
      ) : null}
      <ul className="recent">
        {open.map((issue) => (
          <li key={issue.key}>
            <p>{issue.summary}</p>
            {issue.suggestion ? <p className="quiet">{issue.suggestion}</p> : null}
            <div className="actions">
              <button className="ghost" type="button" onClick={() => void mark(issue, "resolved")}>
                Resolve
              </button>
              <button className="texty" type="button" onClick={() => void mark(issue, "ignored")}>
                Ignore
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}
