import type { BookCompile } from "@/data/compile";

const PAGES = [
  ["dedication", "Dedication"],
  ["copyright", "Copyright"],
  ["acknowledgments", "Acknowledgments"],
  ["about", "About the author"],
  ["alsoBy", "Also by"],
] as const;

/** The pages around the story. An empty one is left out of the book. */
export function FrontAndBack({
  book,
  onChange,
}: {
  book: BookCompile;
  onChange: (book: BookCompile) => void;
}) {
  return PAGES.map(([key, label]) => (
    <label className="field" key={key}>
      <span>{label}</span>
      <textarea
        rows={3}
        value={book[key]}
        onChange={(event) => onChange({ ...book, [key]: event.target.value })}
      />
    </label>
  ));
}
