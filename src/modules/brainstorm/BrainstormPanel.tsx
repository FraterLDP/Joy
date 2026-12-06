import { ChatDesk, listProviders, moduleMarker } from "@joy/ai";

export function BrainstormPanel() {
  if (import.meta.env.VITE_JOY_EDITION === "pioneer") return <ChatDesk />;
  const providers = listProviders();
  return (
    <section className="placeholder" data-build={moduleMarker()}>
      <h1>A place to think beside the page.</h1>
      <p className="lede">
        This space is for questions. It does not write the manuscript. Nothing is inserted unless
        you copy it yourself.
      </p>
      <ol className="lede">
        <li>Leave AI off if you want. The book does not change.</li>
        <li>When a connection exists, you choose where a model runs.</li>
        <li>This is the classic build. It cannot take that step.</li>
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
