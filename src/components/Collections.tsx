import { useEffect, useState } from "react";
import {
  addScene,
  emptyCollections,
  normalizeCollections,
  refreshFromSearch,
  removeScene,
  scenesFromHits,
  type CollectionFile,
} from "@/data/collections";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";

/** Named lists of scenes, kept in the project folder. */
export function Collections({
  query = "",
  onSaved,
}: {
  /** The search box text, used when saving the current results. */
  query?: string;
  onSaved?: () => void;
}) {
  const path = useProject((state) => state.opened?.path ?? "");
  const nodes = useProject((state) => state.opened?.nodes ?? []);
  const sceneId = useProject((state) => state.scene?.id ?? "");
  const hits = useProject((state) => state.hits);
  const selectScene = useProject((state) => state.selectScene);
  const [file, setFile] = useState<CollectionFile>(emptyCollections());
  const [name, setName] = useState("");
  const [openId, setOpenId] = useState("");

  useEffect(() => {
    if (!path) return;
    let active = true;
    void projectApi()
      .then((api) => api.loadCollections(path))
      .then((loaded) => {
        if (active) setFile(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path]);

  async function store(next: CollectionFile) {
    const clean = normalizeCollections(next);
    setFile(clean);
    if (!path) return;
    const saved = await projectApi().then((api) => api.writeCollections(path, clean));
    setFile(saved);
  }

  const scenes = nodes.filter((node) => node.kind === "scene");
  const titleOf = (id: string) => scenes.find((node) => node.id === id)?.title ?? "Missing scene";
  const open = file.collections.find((collection) => collection.id === openId) ?? null;

  return (
    <div>
      <p className="sidebar-label">Collections</p>
      <label className="field">
        <span className="visually-hidden">Collection name</span>
        <input
          aria-label="Collection name"
          value={name}
          placeholder="Name a collection"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <div className="actions">
        <button
          className="ghost"
          type="button"
          disabled={!name.trim() || !sceneId}
          onClick={() => {
            const id = crypto.randomUUID();
            void store({
              collections: [
                ...file.collections,
                { id, name: name.trim(), sceneIds: [sceneId], search: "" },
              ],
            });
            setName("");
            setOpenId(id);
          }}
        >
          Save this scene
        </button>
        {query.trim() ? (
          <button
            className="ghost"
            type="button"
            disabled={!name.trim()}
            onClick={() => {
              const id = crypto.randomUUID();
              void store({
                collections: [
                  ...file.collections,
                  {
                    id,
                    name: name.trim(),
                    sceneIds: scenesFromHits(hits),
                    search: query.trim(),
                  },
                ],
              });
              setName("");
              setOpenId(id);
              onSaved?.();
            }}
          >
            Save this search
          </button>
        ) : null}
      </div>
      <ul className="search-hits">
        {file.collections.map((collection) => (
          <li key={collection.id}>
            <button
              type="button"
              onClick={() => setOpenId(collection.id === openId ? "" : collection.id)}
            >
              <span className="search-hit-head">
                <strong>{collection.name}</strong>
              </span>
              <span className="quiet">
                {collection.sceneIds.length} {collection.sceneIds.length === 1 ? "scene" : "scenes"}
                {collection.search ? ` · “${collection.search}”` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open ? (
        <div>
          <ul className="search-hits">
            {open.sceneIds.length === 0 ? <li className="quiet">No scenes in this list.</li> : null}
            {open.sceneIds.map((id) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => {
                    if (scenes.some((node) => node.id === id)) void selectScene(id);
                  }}
                >
                  <span className="search-hit-head">
                    <strong>{titleOf(id)}</strong>
                  </span>
                </button>
                <button
                  className="texty"
                  type="button"
                  onClick={() => void store(removeScene(file, open.id, id))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <div className="actions">
            {sceneId && !open.sceneIds.includes(sceneId) ? (
              <button
                className="ghost"
                type="button"
                onClick={() => void store(addScene(file, open.id, sceneId))}
              >
                Add this scene
              </button>
            ) : null}
            {open.search ? (
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  if (!path) return;
                  void projectApi()
                    .then((api) => api.search(path, open.search))
                    .then((found) =>
                      store({
                        collections: file.collections.map((collection) =>
                          collection.id === open.id
                            ? refreshFromSearch(collection, found)
                            : collection,
                        ),
                      }),
                    );
                }}
              >
                Refresh from search
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
