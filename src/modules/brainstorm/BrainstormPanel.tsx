import { useState } from "react";
import { aiAvailable, listProviders, moduleMarker } from "@joy/ai";
import { selectById } from "@/data/aiPolicy";
import { defaultProjectAi } from "@/data/types";
import { AskBox } from "@/components/AskBox";
import { useProject } from "@/state/project";
import { useWorld } from "@/state/world";

const edition = import.meta.env.VITE_JOY_EDITION;

const prompts = [
  { label: "Character", question: "What does this person want, and what would they refuse?" },
  { label: "Plot", question: "What trouble follows from what is already true?" },
  { label: "What if", question: "What if the thing they want costs someone they love?" },
];

export function BrainstormPanel() {
  const opened = useProject((state) => state.opened);
  const scene = useProject((state) => state.scene);
  const entries = useWorld((state) => state.bundle.entries);
  const [prompt, setPrompt] = useState(prompts[0]?.question ?? "");
  const ai = opened?.manifest.ai ?? defaultProjectAi();
  const providers = listProviders();
  if (!aiAvailable()) {
    return (
      <section className="placeholder" data-build={moduleMarker()}>
        <p className="kind">Brainstorm</p>
        <h1>A place to think beside the page.</h1>
        <p className="lede">
          This space is for questions. It does not write the manuscript. Nothing is inserted unless
          you copy it yourself.
        </p>
        <ol className="lede">
          <li>Leave AI off if you want. The book does not change.</li>
          <li>When a connection exists, you choose where a model runs.</li>
          {edition === "classic" ? (
            <li>This is the classic build. It cannot take that step.</li>
          ) : (
            <li>This pioneer build has room for a connection. It does not open one yet.</li>
          )}
        </ol>
        <ul className="recent">
          {providers.map((provider) => (
            <li key={provider.id}>
              <strong>{provider.label}.</strong> {provider.summary}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const visibleEntries = selectById(
    entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      entryType: entry.entryType,
      body: entry.body,
    })),
    ai.context.entryIds,
  );
  const scenes =
    scene && sceneVisible(opened?.nodes ?? [], scene.id, ai)
      ? [{ id: scene.id, title: "This scene", body: scene.body }]
      : [];

  return (
    <section className="placeholder" data-build={moduleMarker()}>
      <p className="kind">Brainstorm</p>
      <h1>Questions beside the page.</h1>
      <p className="lede">
        Answers stay here. Copy what you want. Nothing is written into the manuscript.
      </p>
      <div className="actions">
        {prompts.map((item) => (
          <button
            key={item.label}
            className="ghost"
            type="button"
            onClick={() => setPrompt(item.question)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Question</span>
        <textarea
          aria-label="Brainstorm question"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </label>
      <AskBox
        label="Ask"
        purpose="Brainstorm"
        question={prompt}
        ai={ai}
        source={{ entries: visibleEntries, scenes }}
      />
    </section>
  );
}

function sceneVisible(
  nodes: { id: string; parentId: string | null }[],
  sceneId: string,
  ai: { context: { bookIds: string[] | null; chapterIds: string[] | null } },
): boolean {
  const scene = nodes.find((node) => node.id === sceneId);
  const chapter = nodes.find((node) => node.id === scene?.parentId);
  const book = nodes.find((node) => node.id === chapter?.parentId);
  if (ai.context.bookIds && book && !ai.context.bookIds.includes(book.id)) return false;
  if (ai.context.chapterIds && chapter && !ai.context.chapterIds.includes(chapter.id)) return false;
  return true;
}
