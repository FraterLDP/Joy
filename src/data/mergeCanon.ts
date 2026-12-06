import type { CanonEntry, EntryLink, WorldBundle } from "./worldTypes";

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = key(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function joinText(values: string[], separator: string): string {
  return [
    ...new Set(
      values.flatMap((value) => value.split(separator).map((part) => part.trim())).filter(Boolean),
    ),
  ].join(separator);
}

function mergeBodies(entries: CanonEntry[]): string {
  return entries.reduce((combined, { body }) => {
    if (!body.trim() || ("\n\n" + combined + "\n\n").includes("\n\n" + body + "\n\n")) {
      return combined;
    }
    return combined ? combined + "\n\n" + body : body;
  }, "");
}

export function planEntryMerge(world: WorldBundle, keepId: string, selectedIds: string[]) {
  const keep = world.entries.find((entry) => entry.id === keepId);
  const sources = world.entries.filter(
    (entry) => entry.id !== keepId && selectedIds.includes(entry.id),
  );
  if (!keep || !selectedIds.includes(keepId) || sources.length === 0) {
    throw new Error("Select at least two existing entries and choose which one to keep.");
  }
  const removed = new Set(sources.map((entry) => entry.id));
  const redirect = (id: string) => (removed.has(id) ? keepId : id);
  function redirectLinks(links: EntryLink[], owner: string) {
    return uniqueBy(
      links
        .map((link) => ({ ...link, targetId: redirect(link.targetId) }))
        .filter((link) => link.targetId !== owner),
      (link) => JSON.stringify([link.targetId, link.label]),
    );
  }
  const all = [keep, ...sources];
  const fields = new Map(keep.fields.map((field) => [field.key, field]));
  for (const source of sources) {
    for (const field of source.fields) {
      const previous = fields.get(field.key);
      fields.set(
        field.key,
        previous
          ? {
              ...previous,
              value: joinText([previous.value, field.value], " · "),
              secret: previous.secret || field.secret,
              spoilerLevel: Math.max(previous.spoilerLevel, field.spoilerLevel),
            }
          : field,
      );
    }
  }
  const aliases = uniqueBy(
    all.flatMap((entry) => [entry.title, ...entry.aliases]),
    (name) => name.trim().toLowerCase(),
  ).slice(1);
  const merged: CanonEntry = {
    ...keep,
    aliases,
    tags: uniqueBy(
      all.flatMap((entry) => entry.tags),
      (tag) => tag.toLowerCase(),
    ),
    body: mergeBodies(all),
    fields: [...fields.values()],
    progressions: uniqueBy(
      all.flatMap((entry) => entry.progressions),
      (entry) => entry.id,
    ),
    links: redirectLinks(
      all.flatMap((entry) => entry.links),
      keepId,
    ),
    secret: all.some((entry) => entry.secret),
    spoilerLevel: Math.max(...all.map((entry) => entry.spoilerLevel)),
  };
  const linkedEntries = world.entries
    .filter(
      (entry) =>
        entry.id !== keepId &&
        !removed.has(entry.id) &&
        entry.links.some((link) => removed.has(link.targetId)),
    )
    .map((entry) => ({ ...entry, links: redirectLinks(entry.links, entry.id) }));
  const maps = world.maps
    .filter((map) =>
      [...map.pins, ...map.regions].some((item) => item.entryId && removed.has(item.entryId)),
    )
    .map((map) => ({
      ...map,
      pins: map.pins.map((pin) => ({
        ...pin,
        entryId: pin.entryId ? redirect(pin.entryId) : null,
      })),
      regions: map.regions.map((region) => ({
        ...region,
        entryId: region.entryId ? redirect(region.entryId) : null,
      })),
    }));
  const timelines = world.timelines
    .filter((timeline) =>
      timeline.events.some((event) => event.entryIds.some((id) => removed.has(id))),
    )
    .map((timeline) => ({
      ...timeline,
      events: timeline.events.map((event) => ({
        ...event,
        entryIds: [...new Set(event.entryIds.map(redirect))],
      })),
    }));
  const graphs = world.graphs
    .filter((graph) => graph.nodes.some((node) => removed.has(node.entryId)))
    .map((graph) => {
      const keeper =
        graph.nodes.find((node) => node.entryId === keepId) ??
        graph.nodes.find((node) => removed.has(node.entryId));
      if (!keeper) return graph;
      const duplicates = new Set(
        graph.nodes
          .filter((node) => node.id !== keeper.id && redirect(node.entryId) === keepId)
          .map((node) => node.id),
      );
      const redirectNode = (id: string) => (duplicates.has(id) ? keeper.id : id);
      return {
        ...graph,
        nodes: graph.nodes
          .filter((node) => !duplicates.has(node.id))
          .map((node) => ({ ...node, entryId: redirect(node.entryId) })),
        edges: uniqueBy(
          graph.edges
            .map((edge) => ({
              ...edge,
              source: redirectNode(edge.source),
              target: redirectNode(edge.target),
            }))
            .filter((edge) => edge.source !== edge.target),
          (edge) => JSON.stringify([edge.source, edge.target, edge.label]),
        ),
      };
    });
  return { merged, removed, linkedEntries, maps, timelines, graphs };
}

export function mergedEntryScope(allowed: string[] | null, keepId: string, removed: Set<string>) {
  if (allowed === null) return null;
  const allAllowed = allowed.includes(keepId) && [...removed].every((id) => allowed.includes(id));
  return allowed.filter((id) => !removed.has(id) && (id !== keepId || allAllowed));
}
