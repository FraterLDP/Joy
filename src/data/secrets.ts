export interface GatedField {
  key: string;
  label: string;
  value: string;
  secret: boolean;
  spoilerLevel: number;
}

export interface GatedEntry {
  id: string;
  title: string;
  secret: boolean;
  spoilerLevel: number;
  fields: GatedField[];
  body: string;
}

export interface ReaderView {
  id: string;
  title: string;
  body: string;
  fields: { key: string; label: string; value: string }[];
}

/** Hide a secret entry entirely. Hide a field that is secret or above the reader's ceiling. */
export function readerView(entry: GatedEntry, ceiling: number): ReaderView | null {
  if (entry.secret || entry.spoilerLevel > ceiling) return null;
  return {
    id: entry.id,
    title: entry.title,
    body: entry.body,
    fields: entry.fields
      .filter(
        (field) => !field.secret && field.spoilerLevel <= ceiling && field.value.trim() !== "",
      )
      .map((field) => ({ key: field.key, label: field.label, value: field.value })),
  };
}
