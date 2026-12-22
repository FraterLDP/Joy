import { compareDates, formatStoryDate } from "@/data/calendar";
import type { StoryCalendar, Timeline, TimelineEvent } from "@/data/worldTypes";
import { useWorld } from "@/state/world";
import { EmptyPane, Name } from "./EmptyPane";
import { MapFocus } from "./MapPane";

export function TimelinePane() {
  const calendars = useWorld((state) => state.bundle.calendars);
  const timelines = useWorld((state) => state.bundle.timelines);
  const entries = useWorld((state) => state.bundle.entries);
  const maps = useWorld((state) => state.bundle.maps);
  const timelineId = useWorld((state) => state.timelineId);
  const saveTimeline = useWorld((state) => state.saveTimeline);
  const saveCalendar = useWorld((state) => state.saveCalendar);
  const removeTimeline = useWorld((state) => state.removeTimeline);
  const setFocusPin = useWorld((state) => state.setFocusPin);
  const timeline = timelines.find((item) => item.id === timelineId) ?? null;
  const calendar =
    calendars.find((item) => item.id === timeline?.calendarId) ?? calendars[0] ?? null;

  async function createTimeline() {
    if (!calendar) return;
    await saveTimeline({
      id: crypto.randomUUID(),
      title: "Chronicle",
      calendarId: calendar.id,
      events: [],
    });
  }

  return (
    <div className="world-split">
      <aside className="world-list">
        <button className="primary" type="button" onClick={() => void createTimeline()}>
          New timeline
        </button>
        <ul className="recent">
          {timelines.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => useWorld.setState({ timelineId: item.id })}>
                {item.title}
              </button>
            </li>
          ))}
        </ul>
        {calendar ? <CalendarEditor calendar={calendar} onSave={saveCalendar} /> : null}
      </aside>
      {timeline && calendar ? (
        <Chronicle
          timeline={timeline}
          calendar={calendar}
          entries={entries}
          maps={maps.map((map) => ({ id: map.id, title: map.title }))}
          onSave={saveTimeline}
          onDelete={() => void removeTimeline(timeline.id)}
          onFocus={(mapId, pinId) => {
            useWorld.setState({ mapId, focusPinId: pinId });
            setFocusPin(pinId);
          }}
        />
      ) : (
        <EmptyPane
          title="Keep the story's dates straight"
          text="Add what happens before and during the book, in the order it happened. The months can be renamed to suit your world, and an event can point to a place on a map."
          action="Start a timeline"
          onAction={() => void createTimeline()}
        >
          <line x1="30" y1="75" x2="370" y2="75" />
          <Name x={80} y={75} text="The storm" />
          <Name x={200} y={75} text="Lamp goes out" />
          <Name x={320} y={75} text="The trial" />
        </EmptyPane>
      )}
    </div>
  );
}

function CalendarEditor({
  calendar,
  onSave,
}: {
  calendar: StoryCalendar;
  onSave: (calendar: StoryCalendar) => Promise<void>;
}) {
  return (
    <div className="note-card">
      <p className="kind">Calendar</p>
      <input
        aria-label="Calendar name"
        defaultValue={calendar.name}
        key={calendar.id}
        onBlur={(event) => {
          const name = event.target.value.trim();
          if (name) void onSave({ ...calendar, name });
        }}
      />
      {calendar.months.map((month, index) => (
        <label key={`${calendar.id}-${index}`} className="field">
          <span>Month {index + 1}</span>
          <input
            aria-label={`Month ${index + 1} name`}
            defaultValue={month.name}
            onBlur={(event) => {
              const months = calendar.months.map((item, itemIndex) =>
                itemIndex === index ? { ...item, name: event.target.value || item.name } : item,
              );
              void onSave({ ...calendar, months });
            }}
          />
        </label>
      ))}
    </div>
  );
}

function Chronicle({
  timeline,
  calendar,
  entries,
  maps,
  onSave,
  onDelete,
  onFocus,
}: {
  timeline: Timeline;
  calendar: StoryCalendar;
  entries: { id: string; title: string }[];
  maps: { id: string; title: string }[];
  onSave: (timeline: Timeline) => Promise<void>;
  onDelete: () => void;
  onFocus: (mapId: string, pinId: string | null) => void;
}) {
  const months = calendar.months;
  const sorted = [...timeline.events].sort((a, b) =>
    compareDates(
      { year: a.year, month: a.month, day: a.day },
      { year: b.year, month: b.month, day: b.day },
      months,
    ),
  );
  const focus = useWorld((state) => state.focusPinId);
  const active = sorted.find((event) => event.pinId === focus) ?? sorted[0];

  function addEvent() {
    const event: TimelineEvent = {
      id: crypto.randomUUID(),
      title: "Untitled event",
      year: 1,
      month: 1,
      day: 1,
      entryIds: [],
      mapId: null,
      pinId: null,
      summary: "",
    };
    void onSave({ ...timeline, events: [...timeline.events, event] });
  }

  return (
    <div className="world-main">
      <header className="page-head">
        <h2>{timeline.title}</h2>
        <button className="texty" type="button" onClick={onDelete}>
          Delete timeline
        </button>
      </header>
      <div className="actions">
        <button className="ghost" type="button" onClick={addEvent}>
          Add event
        </button>
      </div>
      {sorted.length > 0 ? (
        <label className="field">
          <span>Move along the chronicle</span>
          <input
            type="range"
            min={0}
            max={sorted.length - 1}
            defaultValue={0}
            onChange={(event) => {
              const chosen = sorted[Number(event.target.value)];
              if (!chosen) return;
              if (chosen.mapId) onFocus(chosen.mapId, chosen.pinId);
              else useWorld.setState({ focusPinId: chosen.pinId });
            }}
          />
        </label>
      ) : null}
      {active ? (
        <p>
          <strong>
            {formatStoryDate({ year: active.year, month: active.month, day: active.day }, months)}
          </strong>
          {" · "}
          {active.title}. {active.summary}
        </p>
      ) : null}
      <ul className="recent">
        {sorted.map((event) => (
          <li key={event.id}>
            <EventRow
              event={event}
              calendar={calendar}
              entries={entries}
              maps={maps}
              onChange={(next) =>
                void onSave({
                  ...timeline,
                  events: timeline.events.map((item) => (item.id === next.id ? next : item)),
                })
              }
              onFocus={onFocus}
            />
          </li>
        ))}
      </ul>
      {active?.mapId ? <MapFocus mapId={active.mapId} focusPinId={active.pinId} /> : null}
    </div>
  );
}

function EventRow({
  event,
  calendar,
  entries,
  maps,
  onChange,
  onFocus,
}: {
  event: TimelineEvent;
  calendar: StoryCalendar;
  entries: { id: string; title: string }[];
  maps: { id: string; title: string }[];
  onChange: (event: TimelineEvent) => void;
  onFocus: (mapId: string, pinId: string | null) => void;
}) {
  return (
    <div className="note-card">
      <input
        aria-label="Event title"
        defaultValue={event.title}
        onBlur={(change) => onChange({ ...event, title: change.target.value })}
      />
      <p className="quiet">
        {formatStoryDate({ year: event.year, month: event.month, day: event.day }, calendar.months)}
      </p>
      <label className="field">
        <span>Day</span>
        <input
          type="number"
          min={1}
          defaultValue={event.day}
          onBlur={(change) => onChange({ ...event, day: Number(change.target.value) || 1 })}
        />
      </label>
      <label className="field">
        <span>Month</span>
        <select
          value={event.month}
          onChange={(change) => onChange({ ...event, month: Number(change.target.value) })}
        >
          {calendar.months.map((month, index) => (
            <option key={month.name} value={index + 1}>
              {month.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Year</span>
        <input
          type="number"
          defaultValue={event.year}
          onBlur={(change) => onChange({ ...event, year: Number(change.target.value) || 0 })}
        />
      </label>
      <label className="field">
        <span>Entry</span>
        <select
          value={event.entryIds[0] ?? ""}
          onChange={(change) =>
            onChange({ ...event, entryIds: change.target.value ? [change.target.value] : [] })
          }
        >
          <option value="">None</option>
          {entries.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Map</span>
        <select
          value={event.mapId ?? ""}
          onChange={(change) => {
            const mapId = change.target.value || null;
            onChange({ ...event, mapId });
            if (mapId) onFocus(mapId, event.pinId);
          }}
        >
          <option value="">None</option>
          {maps.map((map) => (
            <option key={map.id} value={map.id}>
              {map.title}
            </option>
          ))}
        </select>
      </label>
      <textarea
        aria-label="Event summary"
        defaultValue={event.summary}
        onBlur={(change) => onChange({ ...event, summary: change.target.value })}
      />
    </div>
  );
}
