import { JoyMark } from "@/components/JoyMark";
import { lastLine } from "@/data/focus";
import { bookWordCount, todayKey } from "@/data/history";
import { plainProse } from "@/data/manuscriptText";
import { dailyPlan, daysAgo } from "@/data/plan";
import { useProject } from "@/state/project";
import { useUi } from "@/state/ui";

/** Where the writer left off: the scene, its last words, the last day written, and today's share. */
export function OpeningScreen() {
  const opening = useUi((state) => state.opening);
  const dismiss = useUi((state) => state.dismissOpening);
  const scene = useProject((state) => state.scene);
  const nodes = useProject((state) => state.opened?.nodes);
  const history = useProject((state) => state.history);
  if (!opening || !nodes) return null;
  const node = nodes.find((item) => item.id === scene?.id);
  const chapter = nodes.find((item) => item.id === node?.parentId);
  const book = nodes.find((item) => item.id === chapter?.parentId);
  const line = lastLine(plainProse(scene?.body ?? ""));
  const today = todayKey();
  const last = Object.keys(history.days)
    .filter((day) => (history.days[day] ?? 0) > 0)
    .sort()
    .at(-1);
  const plan = book
    ? dailyPlan(history.books[book.id], bookWordCount(nodes, book.id), history.days, today)
    : null;
  const share =
    plan?.state === "going" && !plan.dayOff && plan.today > plan.written
      ? `${(plan.today - plan.written).toLocaleString()} words today keeps you on time.`
      : "";
  return (
    <div className="opening" role="dialog" aria-modal="true" aria-labelledby="opening-title">
      <div className="welcome-card">
        <JoyMark size={40} className="opening-mark" />
        <p className="kind">Where you left off</p>
        <h2 id="opening-title">{node?.title ?? "Choose a scene"}</h2>
        {chapter ? (
          <p className="quiet">{[chapter.title, book?.title].filter(Boolean).join(" · ")}</p>
        ) : null}
        <p className="last-line">{line || "The page is still blank."}</p>
        {last || share ? (
          <p className="quiet">
            {last
              ? `You wrote ${(history.days[last] ?? 0).toLocaleString()} words ${daysAgo(last, today)}. `
              : ""}
            {share}
          </p>
        ) : null}
        <button
          className="primary"
          type="button"
          autoFocus
          onClick={() => {
            dismiss();
            // The editor already stands at the old place. The page takes the keys from here.
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>('.manuscript[aria-label="Manuscript"]')
                ?.focus({ preventScroll: true }),
            );
          }}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
