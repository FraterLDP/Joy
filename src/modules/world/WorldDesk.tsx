import { useMemo, useState } from "react";
import { booksForEntry } from "@/data/continuity";
import { mentionedIn, type MentionEntry } from "@/data/mentions";
import { readerView } from "@/data/secrets";
import { fieldsFor, slugify, templatesFor } from "@/data/templates";
import type { CanonEntry } from "@/data/worldTypes";
import { useProject } from "@/state/project";
import { useWorld, type WorldTab } from "@/state/world";
import { GraphPane } from "./GraphPane";
import { MapPane } from "./MapPane";
import { ProseField } from "./ProseField";
import { TimelinePane } from "./TimelinePane";

export function WorldDesk() {
  const features = useProject((state) => state.opened?.manifest.features);
  const tab = useWorld((state) => state.tab);
  const error = useWorld((state) => state.error);
  const setTab = useWorld((state) => state.setTab);
  if (!features) return null;
  const tabs: { id: WorldTab; label: string }[] = [
    { id: "wiki", label: "Wiki" },
    ...(features.maps ? [{ id: "maps" as const, label: "Maps" }] : []),
    ...(features.timelines ? [{ id: "timelines" as const, label: "Timelines" }] : []),
    ...(features.relationships ? [{ id: "bonds" as const, label: "Bonds" }] : []),
    ...(features.secrets ? [{ id: "preview" as const, label: "Preview" }] : []),
  ];
  return (
    <section className="world-desk">
      <header className="world-tabs">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? "primary" : "ghost"}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </header>
      {error ? <p className="banner">{error}</p> : null}
      {tab === "wiki" ? <Wiki /> : null}
      {tab === "maps" && features.maps ? <MapPane /> : null}
      {tab === "timelines" && features.timelines ? <TimelinePane /> : null}
      {tab === "bonds" && features.relationships ? <GraphPane /> : null}
      {tab === "preview" && features.secrets ? <Preview /> : null}
    </section>
  );
}

function Wiki() {
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const entries = useWorld((state) => state.bundle.entries);
  const templates = useWorld((state) => state.bundle.templates);
  const prose = useWorld((state) => state.prose);
  const entryId = useWorld((state) => state.entryId);
  const saveEntry = useWorld((state) => state.saveEntry);
  const removeEntry = useWorld((state) => state.removeEntry);
  const saveTemplates = useWorld((state) => state.saveTemplates);
  const [filter, setFilter] = useState("all");
  const [templateName, setTemplateName] = useState("");
  const allTemplates = templatesFor(templates);
  const entry = entries.find((item) => item.id === entryId) ?? null;
  const mentions = useMemo<MentionEntry[]>(
    () => entries.map((item) => ({ id: item.id, name: item.title, aliases: item.aliases })),
    [entries],
  );

  async function create(entryType: string) {
    const now = new Date().toISOString();
    const created: CanonEntry = {
      id: crypto.randomUUID(),
      entryType,
      title: "Untitled",
      aliases: [],
      tags: [],
      secret: false,
      spoilerLevel: 0,
      fields: fieldsFor(entryType, templates),
      progressions: [],
      links: [],
      body: "",
      created: now,
      updated: now,
    };
    await saveEntry(created);
  }

  return (
    <div className="world-split">
      <aside className="world-list">
        <label className="field">
          <span>Show</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All types</option>
            {allTemplates.map((template) => (
              <option key={template.slug} value={template.slug}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          {allTemplates.slice(0, 4).map((template) => (
            <button
              key={template.slug}
              className="ghost"
              type="button"
              onClick={() => void create(template.slug)}
            >
              {template.name}
            </button>
          ))}
        </div>
        <label className="field">
          <span>More types</span>
          <select
            defaultValue=""
            onChange={(event) => event.target.value && void create(event.target.value)}
          >
            <option value="">Add an entry</option>
            {allTemplates.map((template) => (
              <option key={template.slug} value={template.slug}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
        <form
          className="field"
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
          <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} />
          <button className="ghost" type="submit">
            Save template
          </button>
        </form>
        <ul className="recent">
          {entries
            .filter((item) => filter === "all" || item.entryType === filter)
            .map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => useWorld.setState({ entryId: item.id })}>
                  {item.title}
                  <span className="quiet"> · {item.entryType}</span>
                </button>
              </li>
            ))}
        </ul>
      </aside>
      {entry ? (
        <EntryForm
          entry={entry}
          mentions={mentions.filter((item) => item.id !== entry.id)}
          backlinks={mentionedIn(entry.id, prose, mentions)}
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
          others={entries.filter((item) => item.id !== entry.id)}
          onSave={saveEntry}
          onDelete={() => void removeEntry(entry.id)}
        />
      ) : (
        <p className="lede">
          The wiki is the series bible. It is shared by every book in this project.
        </p>
      )}
    </div>
  );
}

function EntryForm({
  entry,
  mentions,
  backlinks,
  books,
  others,
  onSave,
  onDelete,
}: {
  entry: CanonEntry;
  mentions: MentionEntry[];
  backlinks: { id: string; title: string; kind: string }[];
  books: string[];
  others: CanonEntry[];
  onSave: (entry: CanonEntry) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <div className="world-main">
      <header className="page-head">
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
        <button className="texty" type="button" onClick={onDelete}>
          Delete entry
        </button>
      </header>
      <div className="actions">
        <label className="quiet">
          <input
            type="checkbox"
            checked={entry.secret}
            onChange={(event) => void onSave({ ...entry, secret: event.target.checked })}
          />{" "}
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
      <label className="field">
        <span>Aliases</span>
        <input
          defaultValue={entry.aliases.join(", ")}
          key={`${entry.id}-aliases`}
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
      </label>
      {entry.fields.map((field) => (
        <label key={field.key} className="field">
          <span>
            {field.label}
            {field.secret ? " · secret" : ""}
          </span>
          <input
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
          <label className="quiet">
            <input
              type="checkbox"
              checked={field.secret}
              onChange={(event) =>
                void onSave({
                  ...entry,
                  fields: entry.fields.map((item) =>
                    item.key === field.key ? { ...item, secret: event.target.checked } : item,
                  ),
                })
              }
            />{" "}
            Hide this field
          </label>
        </label>
      ))}
      <p className="kind">Page</p>
      <ProseField
        key={entry.id}
        value={entry.body}
        mentions={mentions}
        onChange={(body) => void onSave({ ...entry, body })}
      />
      <p className="kind">In the series bible</p>
      <p className="quiet">
        {books.length ? `Mentioned in ${books.join(", ")}.` : "Not mentioned in a scene yet."}
      </p>
      <p className="kind">Mentioned in</p>
      {backlinks.length === 0 ? <p className="quiet">No other page uses this name yet.</p> : null}
      <ul className="recent">
        {backlinks.map((link) => (
          <li key={link.id}>
            {link.title} <span className="quiet">{link.kind}</span>
          </li>
        ))}
      </ul>
      <label className="field">
        <span>Link to another entry</span>
        <select
          defaultValue=""
          onChange={(event) => {
            const targetId = event.target.value;
            if (!targetId) return;
            void onSave({ ...entry, links: [...entry.links, { targetId, label: "tied to" }] });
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
    </div>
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
