import { useEffect, useMemo, useState } from "react";
import { findContinuityIssues, readingOrder, type ContinuityIssue } from "@/data/continuity";
import type { ContinuityState } from "@/data/continuityState";
import { emptyContinuity } from "@/data/continuityState";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

/** Continuity issues for the open project, with the writer's resolved and ignored marks applied. */
export function useContinuity() {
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
    const order = readingOrder(opened.nodes);
    const byId = new Map(opened.nodes.map((node) => [node.id, node]));
    const many = opened.nodes.filter((node) => node.kind === "book").length > 1;
    const label = (id: string) => {
      const scene = byId.get(id);
      const chapter = byId.get(scene?.parentId ?? "");
      const book = many ? byId.get(chapter?.parentId ?? "") : undefined;
      const named = scene && !/^scene \d+$/i.test(scene.title) ? scene : undefined;
      return [book, chapter, named].flatMap((node) => node?.title ?? []).join(", ");
    };
    const scenes = prose
      .filter((doc) => doc.kind === "scene")
      .map((doc) => ({
        id: doc.id,
        title: doc.title,
        label: label(doc.id) || doc.title,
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
          body: entry.body,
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

  const open = issues.filter((issue) => issue.status === "open");

  async function save(next: ContinuityState) {
    if (!opened) return;
    setState(next);
    await (await projectApi()).writeContinuity(opened.path, next);
  }

  async function mark(
    which: ContinuityIssue | ContinuityIssue[],
    status: ContinuityIssue["status"],
  ) {
    const keys = [which].flat().map((issue) => issue.key);
    const kept = state.issues.filter((item) => !keys.includes(item.key));
    const marked = status === "open" ? [] : keys.map((key) => ({ key, status }));
    await save({ ...state, issues: [...kept, ...marked] });
  }

  return { enabled: Boolean(opened && enabled), state, issues, open, save, mark };
}
