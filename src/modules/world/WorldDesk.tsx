import { useMemo, useState, type ReactNode } from "react";
import { characterArcs, type CharacterArc } from "@/data/characterArc";
import { booksForEntry } from "@/data/continuity";
import { pinPlace } from "@/data/mapPins";
import { mentionedIn, type MentionEntry } from "@/data/mentions";
import { readerView } from "@/data/secrets";
import { fieldsFor, slugify, templatesFor } from "@/data/templates";
import type { CanonEntry } from "@/data/worldTypes";
import { errorMessage } from "@/lib/message";
import { IconPlus } from "@/components/Icons";
import { PopoverPanel } from "@/components/Popover";
import { usePopover } from "@/components/usePopover";
import { usePhone } from "@/mobile/platform";
import { TopBar } from "@/components/TopBar";
import { ContinuityDesk } from "@/modules/canon/ContinuityDesk";
import { useContinuity } from "@/modules/canon/useContinuity";
import { useForm } from "@/state/form";
import { useProject } from "@/state/project";
import { useWorld, type WorldTab } from "@/state/world";
import { FillPane } from "./FillPane";
import { GraphPane } from "./GraphPane";
import { MapPane } from "./MapPane";
import { ProseField } from "./ProseField";
import { TimelinePane } from "./TimelinePane";

export function WorldDesk() {
  const phone = usePhone();
  const entryId = useWorld((state) => state.entryId);
  const features = useProject((state) => state.opened?.manifest.features);
  const chosen = useWorld((state) => state.tab);
  // Maps, timelines and the rest need a computer's screen.
  const tab = phone ? "wiki" : chosen;
  const error = useWorld((state) => state.error);
  const setTab = useWorld((state) => state.setTab);
  if (!features) return null;
  const tabs: { id: WorldTab; label: string }[] = [
    { id: "wiki", label: "Wiki" },
    { id: "fill", label: "Fill from book" },
    ...(features.continuity ? [{ id: "continuity" as const, label: "Continuity" }] : []),
    ...(features.maps ? [{ id: "maps" as const, label: "Maps" }] : []),
    ...(features.timelines ? [{ id: "timelines" as const, label: "Timelines" }] : []),
    ...(features.relationships ? [{ id: "bonds" as const, label: "Bonds" }] : []),
    ...(features.secrets ? [{ id: "preview" as const, label: "Reader preview" }] : []),
  ];
  return (
    <section className="world-desk view">
      <TopBar>
        {phone ? (
          entryId ? (
            <button type="button" onClick={() => useWorld.setState({ entryId: null })}>
              ← World
            </button>
          ) : (
            <span className="topbar-title">World</span>
          )
        ) : (
          <div className="segmented" role="group" aria-label="World views">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
        <span className="spacer" />
        {tab === "wiki" ? <NewEntryMenu /> : null}
      </TopBar>
      {error ? <p className="banner">{error}</p> : null}
      {tab === "wiki" ? <Wiki /> : null}
      {tab === "fill" ? <FillPane /> : null}
      {tab === "continuity" && features.continuity ? <ContinuityDesk /> : null}
      {tab === "maps" && features.maps ? <MapPane /> : null}
      {tab === "timelines" && features.timelines ? <TimelinePane /> : null}
      {tab === "bonds" && features.relationships ? <GraphPane /> : null}
      {tab === "preview" && features.secrets ? <Preview /> : null}
    </section>
  );
}

const TYPE_COLORS: Record<string, string> = {
  character: "#2048ff",
  place: "#16a34a",
  faction: "#ea580c",
  deity: "#b45309",
  item: "#ca8a04",
  creature: "#0d9488",
  culture: "#db2777",
  religion: "#7c3aed",
  magic: "#9333ea",
  event: "#64748b",
  lore: "#0891b2",
  source: "#475569",
  idea: "#ca8a04",
};

function typeColor(entryType: string) {
  return TYPE_COLORS[entryType] ?? "var(--muted-mark)";
}

function initials(title: string) {
  const words = title.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((word) => word.charAt(0).toUpperCase()).join("") || "?";
}

async function createEntry(entryType: string) {
  const { bundle, saveEntry } = useWorld.getState();
  const now = new Date().toISOString();
  const created: CanonEntry = {
    id: crypto.randomUUID(),
    entryType,
    title: "Untitled",
    aliases: [],
    tags: [],
    secret: false,
    spoilerLevel: 0,
    fields: fieldsFor(entryType, bundle.templates),
    progressions: [],
    links: [],
    body: "",
    created: now,
    updated: now,
  };
  await saveEntry(created);
}

/** The primary New entry button: every entry type, plus saving a custom template. */
function NewEntryMenu() {
  const templates = useWorld((state) => state.bundle.templates);
  const saveTemplates = useWorld((state) => state.saveTemplates);
  const [templateName, setTemplateName] = useState("");
  const { open, setOpen, anchor, trigger } = usePopover();
  const form = useForm();
  const allTemplates = templatesFor(templates, form.types);
  const builtIn = new Set(templatesFor([]).map((template) => template.slug));
  const first = allTemplates.filter(
    (template) => form.types.includes(template.slug) || !builtIn.has(template.slug),
  );
  const rest = allTemplates.filter((template) => !first.includes(template));
  const choice = (template: (typeof allTemplates)[number]) => (
    <button
      key={template.slug}
      className="menu-item"
      type="button"
      onClick={() => {
        setOpen(false);
        void createEntry(template.slug);
      }}
    >
      <span
        className="type-dot"
        style={{ background: typeColor(template.slug) }}
        aria-hidden="true"
      />
      {template.name}
    </button>
  );
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        ref={trigger}
        className="primary"
        type="button"
        aria-expanded={open}
        aria-controls="new-entry-menu"
        onClick={() => setOpen(!open)}
      >
        <IconPlus />
        New entry
      </button>
      {open ? (
        <PopoverPanel id="new-entry-menu" label="Entry types">
          {first.map(choice)}
          {rest.length ? (
            <details>
              <summary className="menu-item">More types</summary>
              {rest.map(choice)}
            </details>
          ) : null}
          <div className="menu-sep" />
          <form
            className="field"
            style={{ padding: "4px 8px 6px" }}
            onSubmit={(event) => {
              event.preventDefault();
              const name = templateName.trim();
              if (!name) return;
              const slug = slugify(name);
              void saveTemplates([
                ...templates,
                { id: crypto.randomUUID(), name, slug, fields: [{ key: "note", label: "Note" }] },
              ]);
              setTemplateName("");
            }}
          >
            <span>Custom template</span>
            <div className="actions" style={{ flexWrap: "nowrap" }}>
              <input
                aria-label="Custom template"
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
              />
              <button className="ghost" type="submit">
                Save template
              </button>
            </div>
          </form>
        </PopoverPanel>
      ) : null}
    </div>
  );
}

function Wiki() {
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const entries = useWorld((state) => state.bundle.entries);
  const templates = useWorld((state) => state.bundle.templates);
  const maps = useWorld((state) => state.bundle.maps);
  const timelines = useWorld((state) => state.bundle.timelines);
  const prose = useWorld((state) => state.prose);
  const entryId = useWorld((state) => state.entryId);
  const saveEntry = useWorld((state) => state.saveEntry);
  const removeEntry = useWorld((state) => state.removeEntry);
  const { open: issues } = useContinuity();
  const mergeEntries = useWorld((state) => state.mergeEntries);
  const [mergeIds, setMergeIds] = useState<string[] | null>(null);
  const [keepId, setKeepId] = useState("");
  const [merging, setMerging] = useState(false);
  const [mergeNote, setMergeNote] = useState("");
  const selected = entries.filter((item) => mergeIds?.includes(item.id));
  const keeper = selected.find((item) => item.id === keepId) ?? selected[0];
  async function mergeSelected() {
    if (!keeper || selected.length < 2 || merging) return;
    setMerging(true);
    setMergeNote("");
    try {
      await mergeEntries(
        keeper.id,
        selected.map((item) => item.id),
      );
      setMergeIds(null);
      setMergeNote(`Merged ${selected.length} entries into ${keeper.title}.`);
    } catch (error) {
      setMergeNote(errorMessage(error));
    } finally {
      setMerging(false);
    }
  }
  const [filter, setFilter] = useState("all");
  const allTemplates = templatesFor(templates, [...useForm().types, "source", "idea"]);
  const typeName = (slug: string) =>
    allTemplates.find((template) => template.slug === slug)?.name ?? slug;
  const entry = entries.find((item) => item.id === entryId) ?? null;
  const arc = useMemo(() => {
    if (!entry || entry.entryType !== "character") return null;
    return (
      characterArcs(
        nodes,
        prose.filter((doc) => doc.kind === "scene").map((doc) => ({ id: doc.id, body: doc.body })),
        [
          {
            id: entry.id,
            title: entry.title,
            aliases: entry.aliases,
            entryType: entry.entryType,
            progressions: entry.progressions.map((item) => ({
              fieldKey: item.fieldKey,
              value: item.value,
              sceneId: item.sceneId,
            })),
          },
        ],
      )[0] ?? { entryId: entry.id, name: entry.title, stops: [] }
    );
  }, [entry, nodes, prose]);
  const mentions = useMemo<MentionEntry[]>(
    () => entries.map((item) => ({ id: item.id, name: item.title, aliases: item.aliases })),
    [entries],
  );

  return (
    <div className="wiki">
      <aside className="wiki-list" aria-label="Entries">
        <select
          aria-label="Show"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">All types</option>
          {allTemplates.map((template) => (
            <option key={template.slug} value={template.slug}>
              {template.name}
            </option>
          ))}
        </select>
        {mergeIds === null && entries.length > 1 ? (
          <button
            className="ghost merge-entries"
            type="button"
            onClick={() => {
              setKeepId(entryId ?? "");
              setMergeIds(entryId ? [entryId] : []);
              setMergeNote("");
            }}
          >
            Merge entries
          </button>
        ) : null}
        {entries.length === 0 ? (
          <p className="quiet" style={{ padding: "4px 8px" }}>
            No entries yet. Use New entry to add a person or a place.
          </p>
        ) : null}
        {entries
          .filter((item) => filter === "all" || item.entryType === filter)
          .map((item) =>
            mergeIds ? (
              <label key={item.id} className="entry-row">
                <input
                  type="checkbox"
                  checked={mergeIds.includes(item.id)}
                  disabled={merging}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setMergeIds((ids) =>
                      checked
                        ? [...(ids ?? []), item.id]
                        : (ids ?? []).filter((id) => id !== item.id),
                    );
                  }}
                />
                <span className="name">{item.title}</span>
                <span className="type">{typeName(item.entryType)}</span>
              </label>
            ) : (
              <button
                key={item.id}
                className="entry-row"
                type="button"
                aria-current={item.id === entryId ? "true" : undefined}
                onClick={() => useWorld.setState({ entryId: item.id })}
              >
                <span
                  className="type-dot"
                  style={{ background: typeColor(item.entryType) }}
                  aria-hidden="true"
                />
                <span className="name">{item.title}</span>
                <span className="type">{typeName(item.entryType)}</span>
              </button>
            ),
          )}
        {mergeIds === null && mergeNote ? <p role="status">{mergeNote}</p> : null}
      </aside>
      {mergeIds ? (
        <section className="wiki-empty" aria-label="Merge entries">
          <h2>Merge entries</h2>
          <p>Select duplicates, then choose the entry whose name and type to keep.</p>
          {selected.length > 0 ? (
            <label className="field">
              <span>Keep entry</span>
              <select
                value={keeper?.id ?? ""}
                disabled={merging}
                onChange={(event) => setKeepId(event.target.value)}
              >
                {selected.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {selected.length > 1 ? (
            <p className="quiet">
              The other entries will be removed after their names, content, and references are
              combined into the entry you keep.
            </p>
          ) : null}
          {mergeNote ? <p role="alert">{mergeNote}</p> : null}
          <div className="actions">
            <button
              className="ghost"
              type="button"
              disabled={merging}
              onClick={() => {
                setMergeIds(null);
                setMergeNote("");
              }}
            >
              Cancel
            </button>
            <button
              className="primary"
              type="button"
              disabled={selected.length < 2 || merging}
              onClick={() => void mergeSelected()}
            >
              {merging ? "Merging…" : `Merge ${selected.length} entries`}
            </button>
          </div>
        </section>
      ) : entry ? (
        <EntryForm
          entry={entry}
          typeName={typeName(entry.entryType)}
          mentions={mentions.filter((item) => item.id !== entry.id)}
          backlinks={mentionedIn(entry.id, prose, mentions)}
          arc={arc}
          books={booksForEntry(
            entry.id,
            prose
              .filter((doc) => doc.kind === "scene")
              .map((doc) => {
                const scene = nodes.find((node) => node.id === doc.id);
                const chapter = nodes.find((node) => node.id === scene?.parentId);
                const book = nodes.find((node) => node.id === chapter?.parentId);
                return {
                  bookTitle: book?.title ?? "This series",
                  title: doc.title,
                  body: doc.body,
                };
              }),
            mentions,
          )}
          pins={maps.flatMap((map) =>
            map.pins
              .filter((pin) => pin.entryId === entry.id)
              .map((pin) => ({ id: pin.id, x: pin.x, y: pin.y, map: map.title })),
          )}
          events={timelines.flatMap((timeline) =>
            timeline.events
              .filter((event) => event.entryIds.includes(entry.id))
              .map((event) => ({ id: event.id, title: event.title, year: event.year })),
          )}
          issues={issues
            .filter((issue) => issue.entryIds.includes(entry.id))
            .map((issue) => issue.summary)}
          others={entries.filter((item) => item.id !== entry.id)}
          onSave={saveEntry}
          onDelete={() => void removeEntry(entry.id)}
        />
      ) : (
        <div className="wiki-empty">
          <p className="lede">
            The wiki is the series bible. It is shared by every book in this project.
          </p>
        </div>
      )}
    </div>
  );
}

const SPOILERS = ["Open", "Hint", "Turn", "Ending"];

function EntryForm({
  entry,
  typeName,
  mentions,
  backlinks,
  arc = null,
  books,
  pins,
  events,
  issues,
  others,
  onSave,
  onDelete,
}: {
  entry: CanonEntry;
  typeName: string;
  mentions: MentionEntry[];
  backlinks: { id: string; title: string; kind: string }[];
  arc?: CharacterArc | null;
  books: string[];
  pins: { id: string; x: number; y: number; map: string }[];
  events: { id: string; title: string; year: number }[];
  issues: string[];
  others: CanonEntry[];
  onSave: (entry: CanonEntry) => Promise<void>;
  onDelete: () => void;
}) {
  // A flag belongs to a field when it names that field; the rest show under the name.
  const fieldIssues = (key: string, label: string) =>
    issues.filter((summary) => {
      const text = summary.toLowerCase();
      return text.includes(` ${key.toLowerCase()}`) || text.includes(` ${label.toLowerCase()}`);
    });
  const placed = new Set(entry.fields.flatMap((field) => fieldIssues(field.key, field.label)));
  const general = issues.filter((summary) => !placed.has(summary));
  const pin = pins[0];
  return (
    <div className="wiki-body">
      <article className="entry-page">
        <header className="entry-head">
          <div className="entry-avatar" aria-hidden="true">
            {initials(entry.title)}
          </div>
          <div>
            <input
              key={entry.id}
              className="title-input"
              aria-label="Entry name"
              defaultValue={entry.title}
              onBlur={(event) => {
                const title = event.target.value.trim();
                if (title && title !== entry.title) void onSave({ ...entry, title });
              }}
            />
            <div className="chips">
              <span className="chip">{typeName}</span>
              {entry.secret ? <span className="chip">Secret</span> : null}
              {entry.spoilerLevel > 0 ? (
                <span className="chip">{SPOILERS[entry.spoilerLevel]}</span>
              ) : null}
              {books.length ? <span className="chip">{books.join(", ")}</span> : null}
              {issues.length ? (
                <span className="chip warn">
                  {issues.length} continuity {issues.length === 1 ? "flag" : "flags"}
                </span>
              ) : null}
            </div>
          </div>
        </header>
        {general.map((summary) => (
          <p key={summary} className="field-warning">
            {summary}
          </p>
        ))}
        <div className="entry-controls">
          <label className="quiet">
            <input
              type="checkbox"
              checked={entry.secret}
              onChange={(event) => void onSave({ ...entry, secret: event.target.checked })}
            />
            Secret
          </label>
          <label className="quiet">
            Spoiler
            <select
              value={entry.spoilerLevel}
              onChange={(event) =>
                void onSave({ ...entry, spoilerLevel: Number(event.target.value) })
              }
            >
              <option value={0}>Open</option>
              <option value={1}>Hint</option>
              <option value={2}>Turn</option>
              <option value={3}>Ending</option>
            </select>
          </label>
        </div>
        <dl className="entry-fields">
          <dt>
            <label htmlFor={`${entry.id}-aliases`}>Aliases</label>
          </dt>
          <dd>
            <input
              id={`${entry.id}-aliases`}
              defaultValue={entry.aliases.join(", ")}
              key={`${entry.id}-aliases`}
              placeholder="Other names, separated by commas"
              onBlur={(event) =>
                void onSave({
                  ...entry,
                  aliases: event.target.value
                    .split(",")
                    .map((part) => part.trim())
                    .filter(Boolean),
                })
              }
            />
          </dd>
          {entry.fields.map((field) => {
            const flags = fieldIssues(field.key, field.label);
            return (
              <FieldRow
                key={field.key}
                id={`${entry.id}-${field.key}`}
                label={`${field.label}${field.secret ? " · secret" : ""}`}
              >
                <div className="value">
                  <input
                    id={`${entry.id}-${field.key}`}
                    defaultValue={field.value}
                    key={`${entry.id}-${field.key}`}
                    onBlur={(event) =>
                      void onSave({
                        ...entry,
                        fields: entry.fields.map((item) =>
                          item.key === field.key ? { ...item, value: event.target.value } : item,
                        ),
                      })
                    }
                  />
                  <label className="quiet hide-field">
                    <input
                      type="checkbox"
                      checked={field.secret}
                      onChange={(event) =>
                        void onSave({
                          ...entry,
                          fields: entry.fields.map((item) =>
                            item.key === field.key
                              ? { ...item, secret: event.target.checked }
                              : item,
                          ),
                        })
                      }
                    />
                    Hide this field
                  </label>
                </div>
                {flags.map((summary) => (
                  <p key={summary} className="field-warning">
                    {summary}
                  </p>
                ))}
              </FieldRow>
            );
          })}
        </dl>
        <p className="kind">Page</p>
        <ProseField
          key={entry.id}
          label={`Page for ${entry.title || "this entry"}`}
          value={entry.body}
          mentions={mentions}
          onChange={(body) => onSave({ ...entry, body })}
        />
        <div className="entry-foot">
          <label className="field">
            <span>Link to another entry</span>
            <select
              defaultValue=""
              onChange={(event) => {
                const targetId = event.target.value;
                if (!targetId) return;
                void onSave({
                  ...entry,
                  links: [...entry.links, { targetId, label: "tied to" }],
                });
              }}
            >
              <option value="">Choose</option>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.title}
                </option>
              ))}
            </select>
          </label>
          {entry.entryType === "place" ? (
            <button
              className="ghost"
              type="button"
              onClick={() => {
                const { bundle, saveMap } = useWorld.getState();
                const map = bundle.maps[0] ?? null;
                void saveMap(
                  pinPlace(
                    map,
                    { id: entry.id, title: entry.title },
                    {
                      mapId: map?.id ?? crypto.randomUUID(),
                      layerId: map?.layers[0]?.id ?? crypto.randomUUID(),
                      pinId: crypto.randomUUID(),
                    },
                  ),
                );
              }}
            >
              Pin on the map
            </button>
          ) : null}
          <button className="texty" type="button" onClick={onDelete}>
            Move to trash
          </button>
        </div>
      </article>
      <aside className="entry-aside" aria-label="About this entry">
        <h2>On the map</h2>
        {pin ? (
          <div className="mini-map" role="img" aria-label={`Pinned on ${pin.map}`}>
            <span className="pin" style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }} />
            <span className="map-name">{pin.map}</span>
          </div>
        ) : (
          <p className="quiet">Not on a map yet.</p>
        )}
        {arc ? (
          <>
            <h2>On the page</h2>
            {arc.stops.length === 0 ? (
              <p className="quiet">Not in a scene yet.</p>
            ) : (
              <ul className="event-list">
                {arc.stops.map((stop) => (
                  <li key={stop.sceneId}>
                    {stop.bookTitle ? `${stop.bookTitle} · ` : ""}
                    {stop.chapterTitle} · {stop.sceneTitle}
                    {stop.progressions.length ? (
                      <span className="quiet">
                        {stop.progressions
                          .map((step) => `${step.fieldKey}: ${step.value}`)
                          .join(", ")}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : null}
        <h2>In the series bible</h2>
        <p className="quiet">
          {books.length ? `Mentioned in ${books.join(", ")}.` : "Not mentioned in a scene yet."}
        </p>
        <h2>Mentioned in</h2>
        {backlinks.length === 0 ? <p className="quiet">No other page uses this name yet.</p> : null}
        <ul className="recent">
          {backlinks.map((link) => (
            <li key={link.id}>
              {link.title} <span className="quiet">{link.kind}</span>
            </li>
          ))}
        </ul>
        <h2>Timeline</h2>
        {events.length === 0 ? <p className="quiet">No timeline events yet.</p> : null}
        <ul className="event-list">
          {events.map((event) => (
            <li key={event.id}>
              {event.title}
              <span className="quiet">year {event.year}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

function FieldRow({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <>
      <dt>
        <label htmlFor={id}>{label}</label>
      </dt>
      <dd>{children}</dd>
    </>
  );
}

function Preview() {
  const entries = useWorld((state) => state.bundle.entries);
  const [ceiling, setCeiling] = useState(0);
  const visible = entries
    .map((entry) => readerView(entry, ceiling))
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  return (
    <div className="world-main">
      <h2>Reader preview</h2>
      <p className="lede">
        Secret pages stay out. Fields marked hidden stay out. Raise the ceiling to see later turns.
      </p>
      <label className="field">
        <span>Show up to</span>
        <select value={ceiling} onChange={(event) => setCeiling(Number(event.target.value))}>
          <option value={0}>Open</option>
          <option value={1}>Hints</option>
          <option value={2}>Turns</option>
          <option value={3}>Endings</option>
        </select>
      </label>
      {visible.map((entry) => (
        <article key={entry.id} className="note-card">
          <h3>{entry.title}</h3>
          {entry.fields.map((field) => (
            <p key={field.key}>
              <span className="quiet">{field.label}. </span>
              {field.value}
            </p>
          ))}
          <p>{entry.body}</p>
        </article>
      ))}
    </div>
  );
}
