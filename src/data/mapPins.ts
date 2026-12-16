import type { StoryMap } from "./worldTypes";

/** A pin for a wiki place, on the first map or a new map named Places. Does not move a pin that is already there. */
export function pinPlace(
  map: StoryMap | null,
  place: { id: string; title: string },
  ids: { mapId: string; layerId: string; pinId: string },
): StoryMap {
  const layer = map?.layers[0] ?? { id: ids.layerId, name: "Places", visible: true };
  const base: StoryMap = map ?? {
    id: ids.mapId,
    title: "Places",
    parentId: null,
    imageName: null,
    layers: [layer],
    pins: [],
    regions: [],
  };
  if (base.pins.some((pin) => pin.entryId === place.id)) return base;
  const slot = base.pins.length;
  return {
    ...base,
    layers: base.layers.length ? base.layers : [layer],
    pins: [
      ...base.pins,
      {
        id: ids.pinId,
        x: Math.min(0.85, 0.18 + (slot % 5) * 0.15),
        y: Math.min(0.85, 0.18 + Math.floor(slot / 5) * 0.15),
        layerId: base.layers[0]?.id ?? layer.id,
        entryId: place.id,
        childMapId: null,
        label: place.title,
      },
    ],
  };
}
