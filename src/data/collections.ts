export interface SceneCollection {
  id: string;
  name: string;
  sceneIds: string[];
  /** Empty when the list was built by hand. A saved search can refresh the scenes. */
  search: string;
}

export interface CollectionFile {
  collections: SceneCollection[];
}

const NAME_LIMIT = 80;
const SEARCH_LIMIT = 200;
const LIST_LIMIT = 2_000;

export function emptyCollections(): CollectionFile {
  return { collections: [] };
}

function clipIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const id = item.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= LIST_LIMIT) break;
  }
  return ids;
}

/** Drops blank names and unknown shapes. A missing file is an empty list. */
export function normalizeCollections(value: unknown): CollectionFile {
  const raw =
    value && typeof value === "object" && "collections" in value
      ? (value as { collections?: unknown }).collections
      : null;
  if (!Array.isArray(raw)) return { collections: [] };
  const collections: SceneCollection[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<SceneCollection>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim().slice(0, NAME_LIMIT) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    collections.push({
      id,
      name,
      sceneIds: clipIds(row.sceneIds),
      search: typeof row.search === "string" ? row.search.trim().slice(0, SEARCH_LIMIT) : "",
    });
  }
  return { collections };
}

export function scenesFromHits(hits: { id: string; kind: string }[]): string[] {
  return clipIds(hits.filter((hit) => hit.kind === "scene").map((hit) => hit.id));
}

export function addScene(
  file: CollectionFile,
  collectionId: string,
  sceneId: string,
): CollectionFile {
  return normalizeCollections({
    collections: file.collections.map((collection) =>
      collection.id === collectionId
        ? { ...collection, sceneIds: [...collection.sceneIds, sceneId] }
        : collection,
    ),
  });
}

export function removeScene(
  file: CollectionFile,
  collectionId: string,
  sceneId: string,
): CollectionFile {
  return {
    collections: file.collections.map((collection) =>
      collection.id === collectionId
        ? { ...collection, sceneIds: collection.sceneIds.filter((id) => id !== sceneId) }
        : collection,
    ),
  };
}

/** Replaces the scenes of a saved search with the scenes in these hits. A hand-built list is unchanged. */
export function refreshFromSearch(
  collection: SceneCollection,
  hits: { id: string; kind: string }[],
): SceneCollection {
  if (!collection.search) return collection;
  return { ...collection, sceneIds: scenesFromHits(hits) };
}
