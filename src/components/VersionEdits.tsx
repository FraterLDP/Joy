import type { SceneUpdate } from "@/data/reconcile";
import { plainWords, type VersionEdit, type VersionPiece } from "@/data/versionEdits";
import { useVersionImport } from "@/state/versionImport";

/** A kept passage longer than this shows only its ends, so a long chapter is quick to review. */
const LONG = 700;

/** Prose without its Markdown marks. Paragraphs stay a blank line apart. */
function reading(text: string): string {
  return text
    .split(/(\s*\n\s*\n\s*)/)
    .map((part) => {
      if (/^\s*\n/.test(part)) return "\n\n";
      const lead = /^\s/.test(part) ? " " : "";
      const tail = /\S\s$/.test(part) ? " " : "";
      const words = plainWords(part);
      return words ? `${lead}${words}${tail}` : part && !part.trim() ? " " : "";
    })
    .join("");
}

function Kept({ text }: { text: string }) {
  const shown = reading(text);
  if (shown.length <= LONG) return <span>{shown}</span>;
  const head = shown.slice(0, 220).replace(/\S*$/, "");
  const tail = shown.slice(-220).replace(/^\S*/, "");
  return (
    <>
      <span>{head}</span>
      <span className="version-gap">⋯</span>
      <span>{tail}</span>
    </>
  );
}

/** The words of one side of an edit. A change that only moves a paragraph or italics is named. */
function side(text: string, other: string): string {
  if (!text) return "";
  if (!text.trim()) return text.includes("\n") ? "¶" : "␣";
  return plainWords(text) === plainWords(other)
    ? `${text.includes("*") ? "[italic or bold] " : ""}${plainWords(text)}`
    : reading(text);
}

function Edit({ edit, disabled }: { edit: VersionEdit; disabled: boolean }) {
  const left = useVersionImport((state) => Boolean(state.left[edit.id]));
  const leave = useVersionImport((state) => state.leave);
  const before = side(edit.before, edit.after);
  const after = side(edit.after, edit.before);
  const what =
    before && after
      ? `Change “${before.trim()}” to “${after.trim()}”`
      : after
        ? `Add “${after.trim()}”`
        : `Cut “${before.trim()}”`;
  const by = edit.author ? ` ${edit.author}.` : "";
  return (
    <button
      type="button"
      className={left ? "version-edit is-left" : "version-edit"}
      aria-pressed={!left}
      aria-label={what}
      title={left ? `Left out.${by} Click to take it.` : `Taken.${by} Click to keep your words.`}
      disabled={disabled}
      onClick={() => leave([edit.id], !left)}
    >
      {before ? <span className="diff-del">{before}</span> : null}
      {after ? <span className="diff-add">{after}</span> : null}
    </button>
  );
}

export function editsIn(pieces: VersionPiece[]): string[] {
  return pieces.flatMap((piece) => (piece.kind === "edit" ? [piece.id] : []));
}

/** One scene of the new version, with every edit in place to take or leave. */
export function SceneEdits({
  scene,
  titled,
  disabled,
}: {
  scene: SceneUpdate;
  titled: boolean;
  disabled: boolean;
}) {
  const left = useVersionImport((state) => state.left);
  const leave = useVersionImport((state) => state.leave);
  const ids = editsIn(scene.pieces);
  const taken = ids.filter((id) => !left[id]).length;
  return (
    <div>
      {titled ? <h3 className="version-scene">{scene.title}</h3> : null}
      {scene.after ? null : <p className="quiet">This scene is empty in the new file.</p>}
      <p className="version-tools">
        <span>
          {taken} of {ids.length} {ids.length === 1 ? "edit" : "edits"} taken
        </span>
        <button
          className="texty"
          type="button"
          disabled={disabled || taken === ids.length}
          onClick={() => leave(ids, false)}
        >
          Take all
        </button>
        <button
          className="texty"
          type="button"
          disabled={disabled || taken === 0}
          onClick={() => leave(ids, true)}
        >
          Leave all
        </button>
      </p>
      <div className="version-diff">
        {scene.pieces.map((piece, index) =>
          piece.kind === "same" ? (
            <Kept key={index} text={piece.text} />
          ) : (
            <Edit key={piece.id} edit={piece} disabled={disabled} />
          ),
        )}
      </div>
    </div>
  );
}
