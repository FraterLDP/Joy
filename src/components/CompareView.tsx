import { proseDiff, type DiffPiece } from "@/data/proseDiff";

function Pieces({ pieces }: { pieces: DiffPiece[] }) {
  return (
    <>
      {pieces.map((piece, index) => (
        <span
          key={`${piece.kind}-${index}`}
          className={piece.kind === "same" ? undefined : `diff-${piece.kind}`}
        >
          {piece.text}
        </span>
      ))}
    </>
  );
}

export function CompareView({
  label,
  before,
  after,
  onBack,
  onRestore,
}: {
  label: string;
  before: string;
  after: string;
  onBack: () => void;
  onRestore: () => void;
}) {
  const diff = proseDiff(before, after);
  return (
    <section className="compare">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onBack}>
          Back to the page
        </button>
        <span>{label}</span>
        <button className="primary" type="button" onClick={onRestore}>
          Restore this snapshot
        </button>
      </header>
      <div className="compare-columns">
        <article>
          <h2>Snapshot</h2>
          <Pieces pieces={diff.left} />
        </article>
        <article>
          <h2>Current</h2>
          <Pieces pieces={diff.right} />
        </article>
      </div>
    </section>
  );
}
