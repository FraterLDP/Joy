import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { draftMapSvg, draftPins } from "@/data/mapDraft";
import type { StoryMap } from "@/data/worldTypes";
import { encodeBase64 } from "@/lib/base64";
import { projectApi } from "@/persistence/api";
import { EmptyPane, Name } from "./EmptyPane";
import { useWorld } from "@/state/world";

const WIDTH = 1000;
const HEIGHT = 700;

export function MapPane() {
  const path = useWorld((state) => state.path);
  const maps = useWorld((state) => state.bundle.maps);
  const entries = useWorld((state) => state.bundle.entries);
  const mapId = useWorld((state) => state.mapId);
  const focusPinId = useWorld((state) => state.focusPinId);
  const saveMap = useWorld((state) => state.saveMap);
  const removeMap = useWorld((state) => state.removeMap);
  const map = maps.find((item) => item.id === mapId) ?? null;
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  const [mode, setMode] = useState<"pin" | "region" | "move">("move");
  const [regionDraft, setRegionDraft] = useState<{ mapId: string; points: [number, number][] }>({
    mapId: "",
    points: [],
  });
  const [layerChoice, setLayerChoice] = useState<string | null>(null);
  const layerId =
    layerChoice && map?.layers.some((layer) => layer.id === layerChoice)
      ? layerChoice
      : (map?.layers[0]?.id ?? "");
  const regionPoints = regionDraft.mapId === map?.id ? regionDraft.points : [];
  const imageUrl = image && image.id === map?.id ? image.url : null;

  useEffect(() => {
    if (!path || !map?.imageName) return;
    let cancelled = false;
    const mapId = map.id;
    void projectApi().then(async (api) => {
      const loaded = await api.readMapImage(path, mapId);
      if (!cancelled && loaded) {
        setImage({ id: mapId, url: `data:${loaded.mediaType};base64,${loaded.base64}` });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [path, map?.id, map?.imageName]);

  async function createMap(parentId: string | null) {
    const id = crypto.randomUUID();
    await saveMap({
      id,
      title: parentId ? "Inner map" : "Untitled map",
      parentId,
      imageName: null,
      layers: [{ id: crypto.randomUUID(), name: "Land", visible: true }],
      pins: [],
      regions: [],
    });
  }

  async function draft() {
    const places = entries.filter((entry) => entry.entryType === "place");
    const links = places.flatMap((place) =>
      place.links
        .filter((link) => places.some((other) => other.id === link.targetId))
        .map((link) => ({ a: place.id, b: link.targetId })),
    );
    const pins = draftPins(
      places.map((place) => ({ id: place.id, name: place.title })),
      links,
    );
    const id = crypto.randomUUID();
    const layer = crypto.randomUUID();
    const svg = draftMapSvg(pins);
    await saveMap({
      id,
      title: "Draft of places",
      parentId: null,
      imageName: null,
      layers: [{ id: layer, name: "Draft", visible: true }],
      pins: pins.map((pin) => ({
        id: crypto.randomUUID(),
        x: pin.x,
        y: pin.y,
        layerId: layer,
        entryId: pin.id,
        childMapId: null,
        label: pin.label,
      })),
      regions: [],
    });
    if (!path) return;
    const bytes = encodeBase64(new TextEncoder().encode(svg));
    await (await projectApi()).writeMapImage(path, id, "draft.svg", bytes);
    await useWorld.getState().load(path);
    useWorld.setState({ mapId: id });
  }

  return (
    <div className="world-split">
      <aside className="world-list">
        <div className="actions">
          <button className="primary" type="button" onClick={() => void createMap(null)}>
            New map
          </button>
          <button className="ghost" type="button" onClick={() => void draft()}>
            Draft from places
          </button>
        </div>
        <ul className="recent">
          {maps.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => useWorld.setState({ mapId: item.id })}>
                {item.title}
                {item.parentId ? <span className="quiet"> · inside another map</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {map ? (
        <div className="world-main">
          <header className="page-head">
            <input
              className="title-input"
              aria-label="Map name"
              defaultValue={map.title}
              key={map.id}
              onBlur={(event) => {
                const title = event.target.value.trim();
                if (title && title !== map.title) void saveMap({ ...map, title });
              }}
            />
            <button className="texty" type="button" onClick={() => void removeMap(map.id)}>
              Move to trash
            </button>
          </header>
          <MapToolbar
            map={map}
            layerId={layerId}
            mode={mode}
            onLayer={setLayerChoice}
            onMode={setMode}
            onUpload={(file) => void upload(path, map, file)}
            onChild={() => void createMap(map.id)}
            onFinishRegion={() => {
              if (regionPoints.length < 3) return;
              void saveMap({
                ...map,
                regions: [
                  ...map.regions,
                  {
                    id: crypto.randomUUID(),
                    layerId: layerId || map.layers[0]?.id || "",
                    entryId: null,
                    label: "Region",
                    points: regionPoints,
                  },
                ],
              });
              setRegionDraft({ mapId: "", points: [] });
              setMode("move");
            }}
          />
          <p className="quiet">
            {maps.filter((item) => item.parentId === map.id).length} map
            {maps.filter((item) => item.parentId === map.id).length === 1 ? "" : "s"} inside this
            one.
          </p>
          <div className="actions">
            {maps
              .filter((item) => item.parentId === map.id)
              .map((child) => (
                <button
                  key={child.id}
                  className="ghost"
                  type="button"
                  onClick={() => useWorld.setState({ mapId: child.id })}
                >
                  Open {child.title}
                </button>
              ))}
          </div>
          <LeafletMap
            imageUrl={imageUrl}
            map={map}
            focusPinId={focusPinId}
            mode={mode}
            onPick={(x, y) => {
              if (mode === "pin") {
                void saveMap({
                  ...map,
                  pins: [
                    ...map.pins,
                    {
                      id: crypto.randomUUID(),
                      x,
                      y,
                      layerId: layerId || map.layers[0]?.id || "",
                      entryId: null,
                      childMapId: null,
                      label: "Pin",
                    },
                  ],
                });
              } else if (mode === "region") {
                setRegionDraft((draft) => ({
                  mapId: map.id,
                  points: [...(draft.mapId === map.id ? draft.points : []), [x, y]],
                }));
              }
            }}
            onOpenChild={(id) => useWorld.setState({ mapId: id, focusPinId: null })}
          />
          <PinEditor map={map} />
        </div>
      ) : (
        <EmptyPane
          title="Put your places on a map"
          text="Use a picture you have, or start with an empty map and drop pins on it. Joy can also draft one from the places in World."
          action="Start a map"
          onAction={() => void createMap(null)}
        >
          <path d="M20 110 Q70 20 160 40 T300 30 Q390 50 370 115 Q250 145 150 125 T20 110Z" />
          <Name x={105} y={70} text="Harbor" />
          <Name x={215} y={100} text="Old mill" />
          <Name x={310} y={65} text="Lighthouse" />
        </EmptyPane>
      )}
    </div>
  );
}

function MapToolbar({
  map,
  layerId,
  mode,
  onLayer,
  onMode,
  onUpload,
  onChild,
  onFinishRegion,
}: {
  map: StoryMap;
  layerId: string;
  mode: "pin" | "region" | "move";
  onLayer: (id: string) => void;
  onMode: (mode: "pin" | "region" | "move") => void;
  onUpload: (file: File) => void;
  onChild: () => void;
  onFinishRegion: () => void;
}) {
  return (
    <div className="actions">
      <select aria-label="Layer" value={layerId} onChange={(event) => onLayer(event.target.value)}>
        {map.layers.map((layer) => (
          <option key={layer.id} value={layer.id}>
            {layer.name}
          </option>
        ))}
      </select>
      <button className="ghost" type="button" onClick={() => onMode("pin")}>
        {mode === "pin" ? "Click the map to drop a pin" : "Add pin"}
      </button>
      <button className="ghost" type="button" onClick={() => onMode("region")}>
        {mode === "region" ? "Click corners" : "Draw region"}
      </button>
      {mode === "region" ? (
        <button className="ghost" type="button" onClick={onFinishRegion}>
          Finish region
        </button>
      ) : null}
      <label className="ghost">
        Upload image
        <input
          className="file-input"
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onUpload(file);
          }}
        />
      </label>
      <button className="ghost" type="button" onClick={onChild}>
        Map inside this map
      </button>
    </div>
  );
}

function PinEditor({ map }: { map: StoryMap }) {
  const entries = useWorld((state) => state.bundle.entries);
  const maps = useWorld((state) => state.bundle.maps);
  const saveMap = useWorld((state) => state.saveMap);
  if (map.pins.length === 0 && map.regions.length === 0) return null;
  return (
    <div className="pin-editor">
      {map.pins.map((pin) => (
        <label key={pin.id} className="field">
          <span>{pin.label || "Pin"}</span>
          <input
            aria-label="Pin label"
            defaultValue={pin.label}
            onBlur={(event) =>
              void saveMap({
                ...map,
                pins: map.pins.map((item) =>
                  item.id === pin.id ? { ...item, label: event.target.value } : item,
                ),
              })
            }
          />
          <select
            aria-label="Linked entry"
            value={pin.entryId ?? ""}
            onChange={(event) =>
              void saveMap({
                ...map,
                pins: map.pins.map((item) =>
                  item.id === pin.id ? { ...item, entryId: event.target.value || null } : item,
                ),
              })
            }
          >
            <option value="">No entry</option>
            {entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Inner map"
            value={pin.childMapId ?? ""}
            onChange={(event) =>
              void saveMap({
                ...map,
                pins: map.pins.map((item) =>
                  item.id === pin.id ? { ...item, childMapId: event.target.value || null } : item,
                ),
              })
            }
          >
            <option value="">No inner map</option>
            {maps
              .filter((item) => item.parentId === map.id)
              .map((child) => (
                <option key={child.id} value={child.id}>
                  {child.title}
                </option>
              ))}
          </select>
        </label>
      ))}
    </div>
  );
}

function LeafletMap({
  imageUrl,
  map,
  focusPinId,
  mode,
  onPick,
  onOpenChild,
}: {
  imageUrl: string | null;
  map: StoryMap;
  focusPinId: string | null;
  mode: "pin" | "region" | "move";
  onPick: (x: number, y: number) => void;
  onOpenChild: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const onPickRef = useRef(onPick);
  const onOpenRef = useRef(onOpenChild);
  useEffect(() => {
    onPickRef.current = onPick;
    onOpenRef.current = onOpenChild;
  });

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true;
    let leafletMap: import("leaflet").Map | null = null;
    void import("leaflet").then((L) => {
      if (!alive || !host.current) return;
      const bounds = L.latLngBounds([
        [0, 0],
        [HEIGHT, WIDTH],
      ]);
      const view = L.map(host.current, {
        crs: L.CRS.Simple,
        minZoom: -2,
        maxZoom: 2,
        zoomControl: true,
      });
      leafletMap = view;
      view.fitBounds(bounds);
      if (imageUrl) L.imageOverlay(imageUrl, bounds).addTo(view);
      else
        L.rectangle(bounds, {
          className: "map-blank",
          color: "#eef1ff",
          weight: 0,
          fillOpacity: 1,
        }).addTo(view);
      const visible = new Set(map.layers.filter((layer) => layer.visible).map((layer) => layer.id));
      for (const region of map.regions) {
        if (region.layerId && !visible.has(region.layerId)) continue;
        L.polygon(
          region.points.map(([x, y]) => L.latLng((1 - y) * HEIGHT, x * WIDTH)),
          { className: "map-region", color: "#2048ff", weight: 1, fillOpacity: 0.2 },
        )
          .bindTooltip(region.label)
          .addTo(view);
      }
      for (const pin of map.pins) {
        if (pin.layerId && !visible.has(pin.layerId)) continue;
        const marker = L.circleMarker(L.latLng((1 - pin.y) * HEIGHT, pin.x * WIDTH), {
          radius: pin.id === focusPinId ? 10 : 6,
          className: "map-pin",
          color: "#2048ff",
          fillOpacity: 0.9,
        })
          .bindTooltip(pin.label)
          .addTo(view);
        marker.on("click", () => {
          if (pin.childMapId) onOpenRef.current(pin.childMapId);
        });
      }
      const focus = map.pins.find((pin) => pin.id === focusPinId);
      if (focus) view.panTo(L.latLng((1 - focus.y) * HEIGHT, focus.x * WIDTH));
      view.on("click", (event) => {
        if (mode === "move") return;
        const x = Math.min(1, Math.max(0, event.latlng.lng / WIDTH));
        const y = Math.min(1, Math.max(0, 1 - event.latlng.lat / HEIGHT));
        onPickRef.current(x, y);
      });
    });
    return () => {
      alive = false;
      leafletMap?.remove();
    };
  }, [imageUrl, map, focusPinId, mode]);

  return <div ref={host} className="map-canvas" />;
}

export function MapFocus({ mapId, focusPinId }: { mapId: string; focusPinId: string | null }) {
  const path = useWorld((state) => state.path);
  const map = useWorld((state) => state.bundle.maps.find((item) => item.id === mapId) ?? null);
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!path || !map?.imageName) return;
    let cancelled = false;
    const mapId = map.id;
    void projectApi().then(async (api) => {
      const loaded = await api.readMapImage(path, mapId);
      if (!cancelled && loaded) {
        setImage({ id: mapId, url: `data:${loaded.mediaType};base64,${loaded.base64}` });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [path, map?.id, map?.imageName]);
  if (!map) return null;
  return (
    <LeafletMap
      imageUrl={image?.id === map.id ? image.url : null}
      map={map}
      focusPinId={focusPinId}
      mode="move"
      onPick={() => undefined}
      onOpenChild={(id) => useWorld.setState({ mapId: id, tab: "maps" })}
    />
  );
}

async function upload(path: string | null, map: StoryMap, file: File) {
  if (!path) return;
  const bytes = encodeBase64(new Uint8Array(await file.arrayBuffer()));
  await (await projectApi()).writeMapImage(path, map.id, file.name, bytes);
  await useWorld.getState().load(path);
  useWorld.setState({ mapId: map.id });
}
