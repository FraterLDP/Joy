export interface CanonField {
  key: string;
  label: string;
  value: string;
  secret: boolean;
  spoilerLevel: number;
}

export interface Progression {
  id: string;
  fieldKey: string;
  value: string;
  sceneId: string;
  year: number | null;
  month: number | null;
  day: number | null;
}

export interface EntryLink {
  targetId: string;
  label: string;
}

export interface CanonEntry {
  id: string;
  entryType: string;
  title: string;
  aliases: string[];
  tags: string[];
  secret: boolean;
  spoilerLevel: number;
  fields: CanonField[];
  progressions: Progression[];
  links: EntryLink[];
  body: string;
  created: string;
  updated: string;
}

export interface MapLayer {
  id: string;
  name: string;
  visible: boolean;
}

export interface MapPin {
  id: string;
  x: number;
  y: number;
  layerId: string;
  entryId: string | null;
  childMapId: string | null;
  label: string;
}

export interface MapRegion {
  id: string;
  layerId: string;
  entryId: string | null;
  label: string;
  points: [number, number][];
}

export interface StoryMap {
  id: string;
  title: string;
  parentId: string | null;
  imageName: string | null;
  layers: MapLayer[];
  pins: MapPin[];
  regions: MapRegion[];
}

export interface StoryCalendar {
  id: string;
  name: string;
  months: { name: string; days: number }[];
}

export interface TimelineEvent {
  id: string;
  title: string;
  year: number;
  month: number;
  day: number;
  entryIds: string[];
  mapId: string | null;
  pinId: string | null;
  summary: string;
}

export interface Timeline {
  id: string;
  title: string;
  calendarId: string;
  events: TimelineEvent[];
}

export interface GraphNode {
  id: string;
  entryId: string;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}

export interface StoryGraph {
  id: string;
  title: string;
  kind: "family" | "faction";
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CustomTemplate {
  id: string;
  name: string;
  slug: string;
  fields: { key: string; label: string }[];
}

export interface WorldBundle {
  entries: CanonEntry[];
  templates: CustomTemplate[];
  maps: StoryMap[];
  calendars: StoryCalendar[];
  timelines: Timeline[];
  graphs: StoryGraph[];
}

export interface MapImage {
  name: string;
  mediaType: string;
  base64: string;
}

export interface ProseDoc {
  id: string;
  title: string;
  kind: string;
  body: string;
}
