import { canonChanges } from "@/data/continuity";
import type { MentionEntry } from "@/data/mentions";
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
  mentions = [],
  restoreLabel = "Restore this snapshot",
}: {
  label: string;
  before: string;
  after: string;
  onBack: () => void;
  onRestore: () => void;
  mentions?: MentionEntry[];
  restoreLabel?: string;
}) {
  const diff = proseDiff(before, after);
  const changes = canonChanges(before, after, mentions);
  return (
    <section className="compare">
      <header className="compare-head">
        <button className="ghost" type="button" onClick={onBack}>
          Back to the page
        </button>
        <span>{label}</span>
        <button className="primary" type="button" onClick={onRestore}>
          {restoreLabel}
        </button>
      </header>
      <div className="compare-columns">
        <article>
          <h2>{restoreLabel === "Keep this one" ? "Current version" : "Snapshot"}</h2>
          <Pieces pieces={diff.left} />
        </article>
        <article>
          <h2>{restoreLabel === "Keep this one" ? "Archived version" : "Current"}</h2>
          <Pieces pieces={diff.right} />
        </article>
      </div>
      {changes.added.length || changes.removed.length ? (
        <p>
          Canon changes: {changes.added.length ? `now mentions ${changes.added.join(", ")}` : ""}
          {changes.added.length && changes.removed.length ? ". " : ""}
          {changes.removed.length ? `no longer mentions ${changes.removed.join(", ")}` : ""}.
        </p>
      ) : (
        <p className="quiet">No canon names changed between these versions.</p>
      )}
    </section>
  );
}
