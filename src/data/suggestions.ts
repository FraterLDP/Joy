export type SuggestionKind = "canon" | "note";
export type SuggestionStatus = "open" | "accepted" | "rejected";

export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  title: string;
  body: string;
  status: SuggestionStatus;
}

export interface SuggestionFile {
  items: Suggestion[];
}

export function emptySuggestions(): SuggestionFile {
  return { items: [] };
}

export function normalizeSuggestions(value: unknown): SuggestionFile {
  const items = Array.isArray((value as { items?: unknown })?.items)
    ? (value as { items: unknown[] }).items
    : [];
  return {
    items: items.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as Partial<Suggestion>;
      if (!row.id || (row.kind !== "canon" && row.kind !== "note")) return [];
      const status = row.status === "accepted" || row.status === "rejected" ? row.status : "open";
      return [
        {
          id: String(row.id),
          kind: row.kind,
          title: String(row.title ?? ""),
          body: String(row.body ?? ""),
          status,
        },
      ];
    }),
  };
}

export function reviewSuggestion(
  file: SuggestionFile,
  id: string,
  status: "accepted" | "rejected",
): SuggestionFile {
  return {
    items: file.items.map((item) => (item.id === id ? { ...item, status } : item)),
  };
}

export function openSuggestions(file: SuggestionFile): Suggestion[] {
  return file.items.filter((item) => item.status === "open");
}
