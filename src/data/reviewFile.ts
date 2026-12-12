import type { Proposal, ProposedField } from "./canonFill";
import type { SuggestedLink } from "./extract";
import type { PlotProposal } from "./plotFill";

export type ReviewKind = "canon" | "plot";

export interface ReviewFile {
  proposals: unknown[];
  links?: unknown[];
}

export function emptyReview(): ReviewFile {
  return { proposals: [] };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function stringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max);
}

function fields(value: unknown): ProposedField[] {
  if (!Array.isArray(value)) return [];
  const out: ProposedField[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const label = text(row.label, 80);
    const fieldValue = text(row.value, 500);
    if (!label && !fieldValue) continue;
    out.push({
      key: text(row.key, 80),
      label,
      value: fieldValue,
      sources: stringList(row.sources, 12),
    });
  }
  return out;
}

/** Drop anything that is not a canon card the review list can show. */
export function normalizeCanonProposals(raw: unknown): Proposal[] {
  if (!Array.isArray(raw)) return [];
  const out: Proposal[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = text(record.name, 120).trim();
    const key = text(record.key, 160).trim() || name.toLowerCase();
    if (!name || !key) continue;
    const count =
      typeof record.count === "number" && record.count > 0 ? Math.round(record.count) : 1;
    out.push({
      key,
      name,
      entryType: text(record.entryType, 40) || "character",
      aliases: stringList(record.aliases, 12),
      summary: text(record.summary, 600),
      fields: fields(record.fields),
      sources: stringList(record.sources, 40),
      sample: text(record.sample, 400),
      count,
      existingId:
        typeof record.existingId === "string" && record.existingId ? record.existingId : null,
    });
  }
  return out;
}

/** Drop anything that is not a plot card the draft list can show. */
export function normalizePlotProposals(raw: unknown): PlotProposal[] {
  if (!Array.isArray(raw)) return [];
  const out: PlotProposal[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = text(record.title, 120).trim();
    const key = text(record.key, 180).trim() || title.toLowerCase();
    if (!title || !key) continue;
    out.push({
      key,
      title,
      pov: text(record.pov, 80),
      goal: text(record.goal, 400),
      conflict: text(record.conflict, 400),
      tags: stringList(record.tags, 16),
      chapterId: text(record.chapterId, 80),
      chapterTitle: text(record.chapterTitle, 120),
      plotline: text(record.plotline, 80) || "Main",
    });
  }
  return out;
}

export function normalizeLinks(raw: unknown): SuggestedLink[] {
  if (!Array.isArray(raw)) return [];
  const out: SuggestedLink[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const left = text(record.left, 120).trim();
    const right = text(record.right, 120).trim();
    if (!left || !right || left.toLowerCase() === right.toLowerCase()) continue;
    const count =
      typeof record.count === "number" && record.count > 0 ? Math.round(record.count) : 1;
    out.push({ left, right, count, sample: text(record.sample, 180) });
  }
  return out;
}
