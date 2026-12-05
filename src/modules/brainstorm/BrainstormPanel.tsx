import { listProviders, moduleMarker } from "@joy/ai";

const edition = import.meta.env.VITE_JOY_EDITION;

export function BrainstormPanel() {
  const providers = listProviders();
  return (
    <section className="placeholder" data-build={moduleMarker()}>
      <p className="kind">Brainstorm</p>
      <h1>A place to think beside the page.</h1>
      <p className="lede">
        This space is for questions. It does not write the manuscript. Nothing is inserted unless
        you accept it, and that step is not built yet.
      </p>
      <ol className="lede">
        <li>Leave AI off if you want. The book does not change.</li>
        <li>When a connection exists, you will choose where a model runs.</li>
        <li>On this computer, a key you supply, or a tool over MCP.</li>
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
