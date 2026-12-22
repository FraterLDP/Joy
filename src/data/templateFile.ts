import { readDesign, type BookDesign } from "./bookDesign";
import { BOOK_FONT_IDS } from "./bookFonts";
import type { BeatTemplate } from "./plot";
import { slugify, templatesFor, FORM_TEMPLATES } from "./templates";
import type { CustomTemplate } from "./worldTypes";

/** Shapes a writer made, in one file another writer can open. It never holds the writing. */
export interface TemplateFile {
  joyTemplates: 1;
  beatSheets: BeatTemplate[];
  entryTypes: CustomTemplate[];
  look?: { design: BookDesign; bodyFont: string; headingFont: string };
}

const MOST = 100;

const clip = (value: unknown, most: number): string =>
  typeof value === "string"
    ? Array.from(value.replace(/\s+/gu, " ").trim()).slice(0, most).join("")
    : "";
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((item) => item && typeof item === "object").slice(0, MOST)
    : [];

/** Reads a file somebody else made. Anything Joy does not know is left out, and ids are new. */
export function readTemplateFile(text: string, newId: () => string): TemplateFile {
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    /* Said below. */
  }
  if (!raw || typeof raw !== "object" || raw.joyTemplates !== 1) {
    throw new Error("That is not a Joy template file.");
  }
  const beatSheets = list(raw.beatSheets).flatMap((sheet): BeatTemplate[] => {
    const name = clip(sheet.name, 80);
    const beats = list(sheet.beats)
      .map((beat) => ({ name: clip(beat.name, 120), detail: clip(beat.detail, 600) }))
      .filter((beat) => beat.name);
    return name && beats.length ? [{ id: newId(), name, beats }] : [];
  });
  const entryTypes = list(raw.entryTypes).flatMap((type): CustomTemplate[] => {
    const name = clip(type.name, 80);
    const slug = slugify(name);
    const keys = new Set<string>();
    const fields = list(type.fields).flatMap((field) => {
      const label = clip(field.label, 80);
      const key = slugify(clip(field.key, 80) || label);
      if (!label || !key || keys.has(key)) return [];
      keys.add(key);
      return [{ key, label }];
    });
    return name && slug ? [{ id: newId(), name, slug, fields }] : [];
  });
  const from =
    raw.look && typeof raw.look === "object" ? (raw.look as Record<string, unknown>) : null;
  const design = from ? readDesign(from.design) : undefined;
  const font = (value: unknown) =>
    typeof value === "string" && BOOK_FONT_IDS.has(value) ? value : "";
  return {
    joyTemplates: 1,
    beatSheets,
    entryTypes,
    ...(design
      ? { look: { design, bodyFont: font(from?.bodyFont), headingFont: font(from?.headingFont) } }
      : {}),
  };
}

/** The ones not already here. A beat sheet counts by name and beats, an entry type by its name. */
export function newTemplates(
  file: TemplateFile,
  beatSheets: BeatTemplate[],
  entryTypes: CustomTemplate[],
): Pick<TemplateFile, "beatSheets" | "entryTypes"> {
  const same = (sheet: BeatTemplate) => JSON.stringify([sheet.name, sheet.beats]);
  const sheets = new Set(beatSheets.map(same));
  const slugs = new Set([...templatesFor(entryTypes), ...FORM_TEMPLATES].map((type) => type.slug));
  const fresh = <T>(items: T[], key: (item: T) => string, seen: Set<string>) =>
    items.filter((item) => !seen.has(key(item)) && seen.add(key(item)));
  return {
    beatSheets: fresh(file.beatSheets, same, sheets),
    entryTypes: fresh(file.entryTypes, (type) => type.slug, slugs),
  };
}

const count = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);

/** "2 beat sheets and 1 entry type", or nothing when there are none. */
export function templateSummary(file: Omit<TemplateFile, "joyTemplates">): string {
  const parts = [
    ...count(file.beatSheets.length, "beat sheet", "beat sheets"),
    ...count(file.entryTypes.length, "World entry type", "World entry types"),
    ...(file.look ? ["a page design"] : []),
  ];
  return parts.length < 3
    ? parts.join(" and ")
    : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}
