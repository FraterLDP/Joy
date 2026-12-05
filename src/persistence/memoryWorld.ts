import { starterMonths } from "@/data/calendar";
import type {
  CanonEntry,
  CustomTemplate,
  MapImage,
  ProseDoc,
  StoryCalendar,
  StoryGraph,
  StoryMap,
  Timeline,
  WorldBundle,
} from "@/data/worldTypes";

interface MemoryImage {
  name: string;
  mediaType: string;
  base64: string;
}

interface MemoryWorld {
  entries: CanonEntry[];
  templates: CustomTemplate[];
  maps: StoryMap[];
  images: Map<string, MemoryImage>;
  calendars: StoryCalendar[];
  timelines: Timeline[];
  graphs: StoryGraph[];
}

const worlds = new Map<string, MemoryWorld>();

function emptyWorld(): MemoryWorld {
  return {
    entries: [],
    templates: [],
    maps: [],
    images: new Map(),
    calendars: [{ id: "starter-year", name: "Starter year", months: starterMonths() }],
    timelines: [],
    graphs: [],
  };
}

function world(path: string): MemoryWorld {
  let current = worlds.get(path);
  if (!current) {
    current = emptyWorld();
    worlds.set(path, current);
  }
  return current;
}

function bundle(path: string): WorldBundle {
  const current = world(path);
  return {
    entries: current.entries.map((entry) => structuredClone(entry)),
    templates: structuredClone(current.templates),
    maps: current.maps.map((map) => structuredClone(map)),
    calendars: structuredClone(current.calendars),
    timelines: structuredClone(current.timelines),
    graphs: structuredClone(current.graphs),
  };
}

function mediaType(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "svg") return "image/svg+xml";
  return "image/png";
}

export const memoryWorldMethods = {
  async loadWorld(path: string) {
    return bundle(path);
  },
  async writeEntry(path: string, entry: CanonEntry) {
    const current = world(path);
    const index = current.entries.findIndex((item) => item.id === entry.id);
    if (index >= 0) current.entries[index] = structuredClone(entry);
    else current.entries.push(structuredClone(entry));
  },
  async deleteEntry(path: string, id: string) {
    const current = world(path);
    current.entries = current.entries.filter((entry) => entry.id !== id);
  },
  async writeTemplates(path: string, templates: CustomTemplate[]) {
    world(path).templates = structuredClone(templates);
  },
  async writeMap(path: string, map: StoryMap) {
    const current = world(path);
    const index = current.maps.findIndex((item) => item.id === map.id);
    if (index >= 0) current.maps[index] = structuredClone(map);
    else current.maps.push(structuredClone(map));
  },
  async deleteMap(path: string, id: string) {
    const current = world(path);
    current.maps = current.maps.filter((map) => map.id !== id);
    current.images.delete(id);
  },
  async writeMapImage(path: string, id: string, fileName: string, bytesBase64: string) {
    const current = world(path);
    const map = current.maps.find((item) => item.id === id);
    if (!map) throw new Error("Save the map before adding an image.");
    const ext = fileName.split(".").pop()?.toLowerCase() || "png";
    const name = `image.${ext}`;
    map.imageName = name;
    current.images.set(id, { name, mediaType: mediaType(name), base64: bytesBase64 });
    return name;
  },
  async readMapImage(path: string, id: string): Promise<MapImage | null> {
    return world(path).images.get(id) ?? null;
  },
  async writeCalendar(path: string, calendar: StoryCalendar) {
    const current = world(path);
    const index = current.calendars.findIndex((item) => item.id === calendar.id);
    if (index >= 0) current.calendars[index] = structuredClone(calendar);
    else current.calendars.push(structuredClone(calendar));
  },
  async deleteCalendar(path: string, id: string) {
    const current = world(path);
    current.calendars = current.calendars.filter((item) => item.id !== id);
  },
  async writeTimeline(path: string, timeline: Timeline) {
    const current = world(path);
    const index = current.timelines.findIndex((item) => item.id === timeline.id);
    if (index >= 0) current.timelines[index] = structuredClone(timeline);
    else current.timelines.push(structuredClone(timeline));
  },
  async deleteTimeline(path: string, id: string) {
    const current = world(path);
    current.timelines = current.timelines.filter((item) => item.id !== id);
  },
  async writeGraph(path: string, graph: StoryGraph) {
    const current = world(path);
    const index = current.graphs.findIndex((item) => item.id === graph.id);
    if (index >= 0) current.graphs[index] = structuredClone(graph);
    else current.graphs.push(structuredClone(graph));
  },
  async deleteGraph(path: string, id: string) {
    const current = world(path);
    current.graphs = current.graphs.filter((item) => item.id !== id);
  },
  async listProse(path: string, scenes: ProseDoc[]): Promise<ProseDoc[]> {
    const entries = world(path).entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      kind: "canon",
      body: entry.body,
    }));
    return [...entries, ...scenes];
  },
};
