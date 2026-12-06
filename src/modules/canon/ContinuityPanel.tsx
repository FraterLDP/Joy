import { useEffect, useMemo, useState } from "react";
import { aiAvailable } from "@joy/ai";
import { AskBox } from "@/components/AskBox";
import { findContinuityIssues, type ContinuityIssue } from "@/data/continuity";
import { defaultProjectAi } from "@/data/types";
import type { ContinuityState } from "@/data/continuityState";
import { emptyContinuity } from "@/data/continuityState";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

export function ContinuityPanel() {
  const opened = useProject((state) => state.opened);
  const entries = useWorld((state) => state.bundle.entries);
  const prose = useWorld((state) => state.prose);
  const timelines = useWorld((state) => state.bundle.timelines);
  const calendars = useWorld((state) => state.bundle.calendars);
  const enabled = opened?.manifest.features.continuity ?? false;
  const [state, setState] = useState<ContinuityState>(emptyContinuity());
  useEffect(() => {
    if (!opened || !enabled) return;
    let cancelled = false;
    void projectApi().then(async (api) => {
      const loaded = await api.loadContinuity(opened.path);
      if (!cancelled) setState(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [opened, enabled]);

  const issues = useMemo(() => {
    if (!opened || !enabled) return [];
    const order = new Map(opened.nodes.map((node) => [node.id, node.order]));
    const scenes = prose
      .filter((doc) => doc.kind === "scene")
      .map((doc) => ({
        id: doc.id,
        title: doc.title,
        body: doc.body,
        order: order.get(doc.id) ?? 0,
      }));
    const months = calendars[0]?.months ?? [];
    const events = timelines.flatMap((timeline) =>
      timeline.events.map((event) => ({
        id: event.id,
        title: event.title,
        date: { year: event.year, month: event.month, day: event.day },
      })),
    );
    const found = findContinuityIssues(
      {
        entries: entries.map((entry) => ({
          id: entry.id,
          title: entry.title,
          aliases: entry.aliases,
          entryType: entry.entryType,
          fields: entry.fields.map((field) => ({ key: field.key, value: field.value })),
          progressions: entry.progressions.map((item) => ({
            fieldKey: item.fieldKey,
            value: item.value,
            sceneId: item.sceneId,
          })),
        })),
        scenes,
        events,
        months,
      },
      state.mode,
    );
    const status = new Map(state.issues.map((item) => [item.key, item.status]));
    return found.map((issue) => ({
      ...issue,
      status: (status.get(issue.key) as ContinuityIssue["status"]) ?? "open",
    }));
  }, [opened, enabled, entries, prose, timelines, calendars, state]);

  if (!opened || !enabled) return null;
  const projectPath = opened.path;
  const open = issues.filter((issue) => issue.status === "open");

  async function save(next: ContinuityState) {
    setState(next);
    await (await projectApi()).writeContinuity(projectPath, next);
  }

  return (
    <section className="continuity-panel">
      <header className="page-head">
        <h2>Continuity</h2>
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
      </header>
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
    </section>
  );

  async function mark(issue: ContinuityIssue, status: "resolved" | "ignored") {
    const issues = [
      ...state.issues.filter((item) => item.key !== issue.key),
      { key: issue.key, status },
    ];
    await save({ ...state, issues });
  }
}
