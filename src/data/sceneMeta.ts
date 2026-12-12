/** Comma-separated labels, trimmed, with duplicates dropped without regard to case. */
export function parseLabels(text: string): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const part of text.split(",")) {
    const label = part.trim();
    if (!label) continue;
    const key = label.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    labels.push(label);
  }
  return labels;
}

export function labelsText(labels: string[]): string {
  return labels.join(", ");
}

/**
 * Text stored in the search index for a scene: the page, then the synopsis,
 * status, and labels when the writer filled them in.
 */
export function searchableSceneText(
  body: string,
  meta: { synopsis?: string; status?: string; labels?: string[] },
): string {
  const extra = [meta.synopsis ?? "", meta.status ?? "", ...(meta.labels ?? [])]
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (extra.length === 0) return body;
  if (!body) return extra.join("\n");
  return `${body}\n\n${extra.join("\n")}`;
}
