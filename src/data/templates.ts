import type { CanonField } from "./worldTypes";

export interface TemplateField {
  key: string;
  label: string;
}

export interface EntryTemplate {
  id: string;
  name: string;
  slug: string;
  fields: TemplateField[];
}

const field = (key: string, label: string): TemplateField => ({ key, label });

export const BUILTIN_TEMPLATES: EntryTemplate[] = [
  {
    id: "character",
    name: "Character",
    slug: "character",
    fields: [
      field("role", "Role"),
      field("desire", "Desire"),
      field("fear", "Fear"),
      field("voice", "Voice"),
    ],
  },
  {
    id: "place",
    name: "Place",
    slug: "place",
    fields: [
      field("region", "Region"),
      field("climate", "Climate"),
      field("sense", "Sense of the place"),
    ],
  },
  {
    id: "faction",
    name: "Faction",
    slug: "faction",
    fields: [field("purpose", "Purpose"), field("stance", "Stance"), field("seat", "Seat")],
  },
  {
    id: "deity",
    name: "Deity",
    slug: "deity",
    fields: [
      field("domain", "Domain"),
      field("worshippers", "Worshipped by"),
      field("signs", "Signs and symbols"),
    ],
  },
  {
    id: "item",
    name: "Item",
    slug: "item",
    fields: [field("kind", "Kind"), field("owner", "Owner"), field("origin", "Origin")],
  },
  {
    id: "creature",
    name: "Creature",
    slug: "creature",
    fields: [
      field("habitat", "Habitat"),
      field("temperament", "Temperament"),
      field("trait", "Notable trait"),
    ],
  },
  {
    id: "culture",
    name: "Culture",
    slug: "culture",
    fields: [field("people", "People"), field("custom", "Custom"), field("taboo", "Taboo")],
  },
  {
    id: "religion",
    name: "Religion",
    slug: "religion",
    fields: [field("focus", "Focus"), field("practice", "Practice"), field("promise", "Promise")],
  },
  {
    id: "magic",
    name: "Magic system",
    slug: "magic",
    fields: [field("source", "Source"), field("cost", "Cost"), field("limit", "Limit")],
  },
  {
    id: "event",
    name: "Event",
    slug: "event",
    fields: [field("when", "When"), field("where", "Where"), field("outcome", "Outcome")],
  },
  {
    id: "lore",
    name: "Lore",
    slug: "lore",
    fields: [
      field("subject", "Subject"),
      field("believedBy", "Believed by"),
      field("tension", "Tension"),
    ],
  },
];

/** Entry types that only some kinds of project need. They are offered where the project asks. */
export const FORM_TEMPLATES: EntryTemplate[] = [
  {
    id: "source",
    name: "Source",
    slug: "source",
    fields: [
      field("author", "Author"),
      field("published", "Published"),
      field("where", "Link or page"),
      field("supports", "What it supports"),
      field("checked", "Checked on"),
    ],
  },
  {
    id: "idea",
    name: "Idea or term",
    slug: "idea",
    fields: [
      field("meaning", "In one sentence"),
      field("first", "Where the reader meets it"),
      field("example", "Example"),
    ],
  },
];

/** `types` puts a project's own types first and adds the ones it needs. */
export function templatesFor(custom: EntryTemplate[], types: string[] = []): EntryTemplate[] {
  const known = [...BUILTIN_TEMPLATES, ...FORM_TEMPLATES];
  const slugs = new Set(known.map((template) => template.slug));
  const first = types.flatMap((slug) => known.find((template) => template.slug === slug) ?? []);
  return [
    ...first,
    ...BUILTIN_TEMPLATES.filter((template) => !first.includes(template)),
    ...custom.filter((template) => template.slug && !slugs.has(template.slug)),
  ];
}

export function fieldsFor(entryType: string, custom: EntryTemplate[]): CanonField[] {
  const template = [...templatesFor(custom), ...FORM_TEMPLATES].find(
    (item) => item.slug === entryType || item.id === entryType,
  );
  return (template?.fields ?? [field("note", "Note")]).map((item) => ({
    key: item.key,
    label: item.label,
    value: "",
    secret: false,
    spoilerLevel: 0,
  }));
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "custom";
}
