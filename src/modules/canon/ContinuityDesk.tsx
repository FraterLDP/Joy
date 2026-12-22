import { useMemo, useState } from "react";
import type { ContinuityIssue, IssueType } from "@/data/continuity";
import type { Passage } from "@/data/passages";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";
import { useWorld } from "@/state/world";
import { useContinuity } from "./useContinuity";

const KIND: Record<IssueType, string> = {
  description: "Described two ways",
  "after-death": "After a death",
  progression: "Out of date",
  spelling: "Spelling",
  "conflicting-attribute": "Two values in World",
  "out-of-order": "Timeline order",
};

type Scope = "all" | "between" | "within";

/** Every contradiction in the project, with the two passages next to each other. */
export function ContinuityDesk() {
  const nodes = useProject((state) => state.opened?.nodes);
  const entries = useWorld((state) => state.bundle.entries);
  const { issues, mark } = useContinuity();
  const [scope, setScope] = useState<Scope>("all");
  const where = useMemo(() => {
    const byId = new Map((nodes ?? []).map((node) => [node.id, node]));
    return (sceneId: string) => {
      const scene = byId.get(sceneId);
      const chapter = byId.get(scene?.parentId ?? "");
      const book = byId.get(chapter?.parentId ?? "");
      return { book, label: [book, chapter, scene].flatMap((node) => node?.title ?? []) };
    };
  }, [nodes]);

  const between = (issue: ContinuityIssue) => {
    const books = issue.passages
      .filter((passage) => passage.sceneId)
      .map((passage) => where(passage.sceneId).book?.id);
    return new Set(books).size > 1;
  };
  const open = issues.filter((issue) => issue.status === "open");
  const aside = issues.filter((issue) => issue.status !== "open");
  const shown = open.filter((issue) => scope === "all" || between(issue) === (scope === "between"));
  const groups = new Map<string, ContinuityIssue[]>();
  for (const issue of shown) {
    const key = `${issue.type}:${issue.entryIds.join()}`;
    groups.set(key, [...(groups.get(key) ?? []), issue]);
  }
  const manyBooks = (nodes ?? []).filter((node) => node.kind === "book").length > 1;

  /** The scene is opened first, so the page does not load again over the selected words. */
  async function go(passage: Passage) {
    await useProject.getState().selectScene(passage.sceneId);
    useUi
      .getState()
      .seekText(passage.find ? { sceneId: passage.sceneId, text: passage.find } : null);
    useUi.getState().setSection("composition");
  }

  function side(passage: Passage, issue: ContinuityIssue) {
    if (!passage.sceneId) {
      const entry = entries.find((item) => item.id === issue.entryIds[0]);
      return (
        <figure key="world">
          <figcaption>World{entry ? ` › ${entry.title}` : ""}</figcaption>
          <blockquote>{passage.text}</blockquote>
          {entry ? (
            <button
              className="ghost"
              type="button"
              onClick={() => {
                useWorld.getState().setTab("wiki");
                useWorld.setState({ entryId: entry.id });
              }}
            >
              Open {entry.title}
            </button>
          ) : null}
        </figure>
      );
    }
    return (
      <figure key={passage.sceneId}>
        <figcaption>{where(passage.sceneId).label.join(" › ")}</figcaption>
        <blockquote>{passage.text}</blockquote>
        <button
          className="ghost"
          type="button"
          onClick={() => {
            void go(passage);
          }}
        >
          Go to these words
        </button>
      </figure>
    );
  }

  return (
    <div className="continuity-desk">
      <header className="page-head">
        <h1>Continuity</h1>
        {manyBooks ? (
          <select
            aria-label="Show contradictions"
            value={scope}
            onChange={(event) => setScope(event.target.value as Scope)}
          >
            <option value="all">In the whole project</option>
            <option value="between">Between books</option>
            <option value="within">Inside one book</option>
          </select>
        ) : null}
      </header>
      <p className="quiet">
        Joy reads every book in this project on your computer, with plain rules. It checks eyes,
        hair and left or right hands for the characters in World, anyone named after their death,
        places spelled two ways, and changes you recorded on a character’s page. It will miss
        things, and some of what it finds will be on purpose.
      </p>
      {shown.length === 0 ? (
        <p role="status">
          {entries.length === 0
            ? "Add your characters and places to World, and Joy can start checking them."
            : open.length > 0
              ? "Nothing of this kind. Choose the whole project to see the rest."
              : "No contradictions found."}
        </p>
      ) : null}
      {[...groups].map(([key, items]) => {
        const name = entries.find((entry) => entry.id === items[0]!.entryIds[0])?.title;
        return (
          <section key={key} aria-label={[KIND[items[0]!.type], name].filter(Boolean).join(": ")}>
            <header className="page-head">
              <h2>
                {name ? `${name} ` : ""}
                <span className="quiet">{KIND[items[0]!.type]}</span>
              </h2>
              {items.length > 1 ? (
                <button className="texty" type="button" onClick={() => void mark(items, "ignored")}>
                  Ignore all {items.length}
                </button>
              ) : null}
            </header>
            {items.map((issue) => (
              <article key={issue.key}>
                <p>
                  {issue.summary}
                  {manyBooks && between(issue) ? (
                    <span className="count">Between books</span>
                  ) : null}
                </p>
                {issue.passages.length ? (
                  <div className="passage-pair">
                    {issue.passages.map((passage) => side(passage, issue))}
                  </div>
                ) : null}
                <div className="actions">
                  <button
                    className="ghost"
                    type="button"
                    onClick={() => void mark(issue, "resolved")}
                  >
                    Resolve
                  </button>
                  <button
                    className="texty"
                    type="button"
                    onClick={() => void mark(issue, "ignored")}
                  >
                    Ignore
                  </button>
                </div>
              </article>
            ))}
          </section>
        );
      })}
      {aside.length ? (
        <details>
          <summary>Set aside {aside.length}</summary>
          <ul className="recent">
            {aside.map((issue) => (
              <li key={issue.key}>
                <span>{issue.summary}</span>
                <button className="texty" type="button" onClick={() => void mark(issue, "open")}>
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
