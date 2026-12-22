import { useState } from "react";
import { AskBox } from "@/components/AskBox";
import type { ContinuityIssue } from "@/data/continuity";
import type { ContinuityState } from "@/data/continuityState";
import { useAiOn } from "@/state/aiOn";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { useContinuity } from "./useContinuity";

const SHOWN = 5;

/** The expandable Continuity section in the right margin. Open while there are flags. */
export function ContinuityPanel() {
  const aiOn = useAiOn();
  const opened = useProject((state) => state.opened);
  const sceneId = useProject((state) => state.scene?.id ?? null);
  const entries = useWorld((state) => state.bundle.entries);
  const prose = useWorld((state) => state.prose);
  const { enabled, state, open, save, mark } = useContinuity();
  const [expanded, setExpanded] = useState<boolean | null>(null);

  if (!opened || !enabled) return null;
  const context = opened.manifest.ai?.context;
  const issues =
    context && (context.bookIds || context.chapterIds || context.entryIds)
      ? ""
      : ` Open issues: ${open.map((issue) => issue.summary).join(" ")}`;
  const isOpen = expanded ?? open.length > 0;
  // This scene's own flags first. The whole list is under World.
  const here = (issue: ContinuityIssue) => (sceneId && issue.sceneIds.includes(sceneId) ? 0 : 1);
  const shown = [...open].sort((a, b) => here(a) - here(b)).slice(0, SHOWN);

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
      {aiOn ? (
        <AskBox
          label={state.mode === "proactive" ? "Ask for a fix" : "Ask about these"}
          purpose={state.mode === "proactive" ? "Suggest a fix" : "Flag a contradiction"}
          question={
            state.mode === "proactive"
              ? `Suggest a fix the writer can accept or reject.${issues}`
              : `Point at contradictions and name the canon entry. Do not rewrite the scene.${issues}`
          }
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
        {shown.map((issue) => (
          <li key={issue.key}>
            <p>{issue.summary}</p>
            {issue.passages
              .filter((passage) => passage.sceneId !== sceneId)
              .slice(0, 1)
              .map((passage) => (
                <blockquote key={passage.sceneId + passage.text}>{passage.text}</blockquote>
              ))}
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
      {open.length > 0 ? (
        <button
          className="texty"
          type="button"
          onClick={() => {
            useWorld.getState().setTab("continuity");
            useUi.getState().setSection("world");
          }}
        >
          {open.length > SHOWN
            ? `See all ${open.length} side by side`
            : "See the passages side by side"}
        </button>
      ) : null}
    </details>
  );
}
