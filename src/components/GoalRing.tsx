import { useProject } from "@/state/project";
import { todayKey, type BookGoal } from "@/data/history";
import { addDays, ringCount, shortDate, weekday, type DailyPlan } from "@/data/plan";
import { PopoverPanel } from "./Popover";
import { usePopover } from "./usePopover";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function planLine(plan: DailyPlan): string {
  if (plan.state === "done") return "The book has reached its word target.";
  if (plan.state === "past") return "That date has passed. Choose a new one to get a new plan.";
  if (plan.dayOff) return "Today is a day off.";
  const left = plan.today - plan.written;
  const over = plan.days === 1 ? "today is the last day" : `${plan.days} writing days left`;
  return left <= 0
    ? `Today's words are done. ${over[0]!.toUpperCase()}${over.slice(1)}.`
    : `${left.toLocaleString()} more today, ${over}.`;
}

export function GoalRing({
  words,
  goal,
  sceneWords,
  onGoal,
  book,
  plan,
}: {
  words: number;
  goal: number;
  sceneWords: number | null;
  onGoal: (words: number) => void;
  book: { id: string; title: string; total: number; goal: BookGoal } | null;
  plan: DailyPlan | null;
}) {
  const { open, setOpen, anchor, trigger } = usePopover();
  const count = ringCount(plan, words, goal);
  const share = Math.min(1, count.words / Math.max(1, count.goal));
  const radius = 9.25;
  const length = 2 * Math.PI * radius;
  const name = count.daily ? "Today's words" : "Session goal";
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className="ring-button"
        type="button"
        aria-label={`${name}: ${count.words} of ${count.goal} words`}
        title={name}
        aria-expanded={open}
        aria-controls="goal-popover"
        onClick={() => setOpen(!open)}
      >
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
          <circle className="ring-track" cx="13" cy="13" r={radius} fill="none" strokeWidth="3.5" />
          <circle
            className="ring-value"
            cx="13"
            cy="13"
            r={radius}
            fill="none"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${share * length} ${length}`}
            transform="rotate(-90 13 13)"
            opacity={share > 0 ? 1 : 0}
          />
        </svg>
      </button>
      {open ? (
        <PopoverPanel
          id="goal-popover"
          label="Word goals"
          className="padded goal-popover"
          autoFocus
        >
          {book ? <BookPlan book={book} plan={plan} /> : null}
          <div className="menu-sep" />
          <label className="form-row">
            <span>Session goal</span>
            <input
              type="number"
              min={1}
              aria-label="Session goal in words"
              value={goal}
              onChange={(event) => onGoal(Number(event.target.value))}
            />
          </label>
          <p className="quiet">
            {Math.max(0, words).toLocaleString()} words this session
            {sceneWords !== null ? ` · ${sceneWords.toLocaleString()} in this scene` : ""}
          </p>
        </PopoverPanel>
      ) : null}
    </div>
  );
}

function BookPlan({
  book,
  plan,
}: {
  book: { id: string; title: string; total: number; goal: BookGoal };
  plan: DailyPlan | null;
}) {
  const days = useProject((state) => state.history.days);
  const update = useProject((state) => state.updateBookGoal);
  const { target, deadline, off = [] } = book.goal;
  return (
    <>
      <p className="goal-title">
        <strong>{book.title}</strong>
        <span className="quiet">
          {book.total.toLocaleString()}
          {target ? ` of ${target.toLocaleString()}` : ""} words
        </span>
      </p>
      <label className="form-row">
        <span>Book length</span>
        <input
          type="number"
          min={0}
          step={1000}
          placeholder="80000"
          value={target || ""}
          onChange={(event) => void update(book.id, Number(event.target.value), deadline, off)}
        />
      </label>
      <label className="form-row">
        <span>Finish by</span>
        <input
          type="date"
          value={deadline}
          onChange={(event) => void update(book.id, target, event.target.value, off)}
        />
      </label>
      {plan ? (
        <>
          <fieldset className="days-off">
            <legend>Days off</legend>
            {DAYS.map((name, index) => (
              <button
                key={name}
                type="button"
                aria-pressed={off.includes(index)}
                aria-label={`${name} off`}
                onClick={() => {
                  const next = off.includes(index)
                    ? off.filter((day) => day !== index)
                    : [...off, index];
                  // A week with no writing day has no plan to make.
                  if (next.length < 7) void update(book.id, target, deadline, next);
                }}
              >
                {name.slice(0, 2)}
              </button>
            ))}
          </fieldset>
          <p role="status">
            {planLine(plan)}
            {plan.finish ? (
              <span className="quiet">
                {" "}
                At the pace of the last two weeks, you finish around {shortDate(plan.finish)}.
              </span>
            ) : null}
          </p>
        </>
      ) : (
        <p className="quiet">
          Give a length and a date, and Joy works out each day's words. A missed day is shared over
          the days left.
        </p>
      )}
      <LastDays days={days} />
    </>
  );
}

/** Two weeks of writing, as small bars. A quiet day is only a gap. */
function LastDays({ days }: { days: Record<string, number> }) {
  const today = todayKey();
  const list = Array.from({ length: 14 }, (_, index) => {
    const day = addDays(today, index - 13);
    return { day, words: Math.max(0, days[day] ?? 0) };
  });
  const most = Math.max(...list.map((item) => item.words));
  if (most === 0) return null;
  const total = list.reduce((sum, item) => sum + item.words, 0);
  return (
    <figure className="last-days">
      <div
        role="img"
        aria-label={`${total.toLocaleString()} words in the last 14 days, ${most.toLocaleString()} on the best day`}
      >
        {list.map((item) => (
          <span
            key={item.day}
            title={`${DAYS[weekday(item.day)]} ${shortDate(item.day)}: ${item.words.toLocaleString()} words`}
            style={{ height: item.words ? `${Math.max(8, (item.words / most) * 100)}%` : "2px" }}
          />
        ))}
      </div>
      <figcaption className="quiet">Last 14 days · {total.toLocaleString()} words</figcaption>
    </figure>
  );
}
