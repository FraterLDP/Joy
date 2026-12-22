import type { NodeMeta } from "@/data/types";
import { usePublish } from "@/state/publish";

/** Which book of the project this screen works on. Nothing to choose when there is one. */
export function BookSelect({
  label,
  books,
  bookId,
  onPick,
}: {
  label: string;
  books: NodeMeta[];
  bookId: string | null;
  onPick?: () => void;
}) {
  if (books.length < 2) return null;
  return (
    <select
      aria-label={label}
      value={bookId ?? ""}
      onChange={(event) => {
        onPick?.();
        usePublish.setState({ bookId: event.target.value });
      }}
    >
      {books.map((item) => (
        <option key={item.id} value={item.id}>
          {item.title}
        </option>
      ))}
    </select>
  );
}
