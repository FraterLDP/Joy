import { resolveEdits } from "./editedWord";
import {
  htmlToMarkdown,
  pdfToText,
  withoutEscapes,
  type ImportedChapter,
  type ImportedScene,
} from "./importText";
import type { LibraryDocInput } from "./library";
import { readRtf, rtfText } from "./rtf";

/** The files of a project, by path, read only when asked for. */
export type ProjectFiles = Map<string, () => Promise<ArrayBuffer>>;

export interface ScrivenerEntry {
  entryType: "character" | "place";
  title: string;
  body: string;
}

export interface ScrivenerProject {
  title: string;
  chapters: ImportedChapter[];
  /** Research and other pages outside the manuscript. */
  library: LibraryDocInput[];
  /** Pages kept in folders called Characters or Places. */
  entries: ScrivenerEntry[];
  /** What Joy cannot hold, by name, so nothing goes missing quietly. */
  left: string[];
}

export interface XmlNode {
  tag: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function unescape(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Reads the plain XML Scrivener writes. */
export function readXml(xml: string): XmlNode {
  const root: XmlNode = { tag: "", attributes: {}, children: [], text: "" };
  const stack = [root];
  const pattern =
    /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const match of xml.matchAll(pattern)) {
    const top = stack[stack.length - 1]!;
    if (match[1] !== undefined) top.text += match[1];
    else if (match[2]) {
      if (stack.length > 1) stack.pop();
    } else if (match[3]) {
      const attributes: Record<string, string> = {};
      for (const pair of (match[4] ?? "").matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes[pair[1]!] = unescape(pair[2] ?? pair[3] ?? "");
      }
      const node: XmlNode = { tag: match[3], attributes, children: [], text: "" };
      top.children.push(node);
      if (!match[5]) stack.push(node);
    } else if (match[6]) top.text += unescape(match[6]);
  }
  return root;
}

const child = (node: XmlNode | undefined, tag: string) =>
  node?.children.find((item) => item.tag === tag);
const words = (node: XmlNode | undefined, tag: string) => child(node, tag)?.text.trim() ?? "";

function find(node: XmlNode, tag: string): XmlNode | undefined {
  for (const item of node.children) {
    if (item.tag === tag) return item;
    const inner = find(item, tag);
    if (inner) return inner;
  }
  return undefined;
}

interface Item {
  id: string;
  type: string;
  title: string;
  status: string;
  label: string;
  compiled: boolean;
  children: Item[];
}

function itemsIn(
  node: XmlNode | undefined,
  labels: Map<string, string>,
  states: Map<string, string>,
) {
  return (node?.children ?? [])
    .filter((entry) => entry.tag === "BinderItem")
    .map((entry): Item => {
      const meta = child(entry, "MetaData");
      return {
        id: entry.attributes.UUID ?? entry.attributes.ID ?? "",
        type: entry.attributes.Type ?? "Text",
        title: words(entry, "Title"),
        status: states.get(words(meta, "StatusID")) ?? "",
        label: labels.get(words(meta, "LabelID")) ?? "",
        compiled: words(meta, "IncludeInCompile") !== "No",
        children: itemsIn(child(entry, "Children"), labels, states),
      };
    });
}

/** Labels and statuses by number. "No Label" and "No Status" are -1, and mean nothing. */
function named(root: XmlNode, settings: string, tag: string): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (node: XmlNode) => {
    for (const item of node.children) {
      if (item.tag === tag && item.attributes.ID !== undefined && item.attributes.ID !== "-1") {
        found.set(item.attributes.ID, item.text.trim());
      }
      visit(item);
    }
  };
  const holder = find(root, settings);
  if (holder) visit(holder);
  return found;
}

interface Page {
  body: string;
  synopsis: string;
  notes: { quote: string; body: string }[];
  /** The page's file, when it is not text: a picture, a PDF, a sound. */
  other: string | null;
}

const CHARACTERS = /^(characters?|cast|people|character sheets?|character profiles?)$/i;
const PLACES = /^(places?|locations?|settings?|setting sheets?|location sheets?)$/i;

/** Blank sheets and how-to pages that Scrivener puts in a new project. */
const FORMS = /^(template sheets|document templates|novel format|sample output)$/i;

const OPEN = "\ue000";
const CLOSE = "\ue001";

export async function readScrivener(files: ProjectFiles): Promise<ScrivenerProject> {
  const paths = [...files.keys()];
  const binder = paths
    .filter((path) => /\.scrivx$/i.test(path) && !/(^|\/)(__MACOSX|\._)/.test(path))
    .sort((a, b) => a.length - b.length)[0];
  if (!binder) {
    throw new Error(
      "That is not a Scrivener project. Choose the folder whose name ends in .scriv, or a .zip of it.",
    );
  }
  const base = binder.includes("/") ? binder.slice(0, binder.lastIndexOf("/") + 1) : "";
  const byPath = new Map(
    paths
      .filter((path) => path.startsWith(base))
      .map((path) => [path.slice(base.length).toLowerCase(), path] as const),
  );
  const bytes = async (path: string): Promise<ArrayBuffer | null> => {
    const actual = byPath.get(path.toLowerCase());
    return actual ? files.get(actual)!() : null;
  };
  const text = async (path: string): Promise<string> => {
    const data = await bytes(path);
    return data ? new TextDecoder().decode(data).replace(/^\uFEFF/, "") : "";
  };

  const root = readXml(new TextDecoder().decode(await files.get(binder)!()));
  const top = itemsIn(
    find(root, "Binder"),
    named(root, "LabelSettings", "Label"),
    named(root, "StatusSettings", "Status"),
  );
  if (!top.length) throw new Error("That Scrivener project has no pages in its binder.");

  const read = async (item: Item): Promise<Page> => {
    const now = `files/data/${item.id}/`.toLowerCase();
    const old = `files/docs/${item.id}`.toLowerCase();
    const first = async (...names: string[]) => {
      for (const name of names) {
        const data = await bytes(name);
        if (data) return rtfText(data);
      }
      return "";
    };
    const rtf = await first(`${now}content.rtf`, `${old}.rtf`);
    const plain = rtf
      ? ""
      : await text(byPath.has(`${now}content.txt`) ? `${now}content.txt` : `${old}.txt`);
    const comments = readXml(
      (await text(`${now}content.comments`)) || (await text(`${old}.comments`)),
    );
    const said = new Map<
      string,
      { index: number; note: { author: string; text: string; created: string } }
    >();
    find(comments, "Comments")
      ?.children.filter((entry) => entry.tag === "Comment")
      .forEach((entry, index) => {
        const footnote = /yes/i.test(entry.attributes.Footnote ?? "");
        const note = pageText(entry.text).replace(/\\(?=[^\w\s])/g, "");
        if (!note) return;
        said.set((entry.attributes.ID ?? "").toLowerCase(), {
          index,
          note: { author: "", text: footnote ? `Footnote: ${note}` : note, created: "" },
        });
      });
    const html = rtf
      ? readRtf(rtf, (address, edge) => {
          const id = /^scrivcmt:\/\/(.+)$/i.exec(address)?.[1]?.toLowerCase() ?? "";
          const found = said.get(id);
          return found ? `${OPEN}${edge === "from" ? "c" : "C"}${found.index}${CLOSE}` : "";
        })
      : "";
    const inline: { quote: string; body: string }[] = [];
    const marked = (rtf ? pageMarkdown(html) : plain.trim())
      // Inline annotations and footnotes are typed into the text between these codes.
      .replace(
        /\{?\\+Scrv\\?_(annot|fn)\b[\s\S]*?\\+text=([\s\S]*?)\\+end\\?_Scrv\\?_\1\}?/g,
        (_, kind: string, inner: string) => {
          const words = inner.replace(/\\(?=[^\w\s])/g, "").trim();
          if (words) inline.push({ quote: "", body: kind === "fn" ? `Footnote: ${words}` : words });
          return "";
        },
      );
    const notes = new Map([...said.values()].map((entry) => [entry.index, entry.note]));
    const resolved = resolveEdits(marked, [], notes);
    const placed = new Set(resolved.comments.map((comment) => comment.text));
    const aside = pageText(await first(`${now}notes.rtf`, `${old}_notes.rtf`));
    const file = [...byPath.keys()].find(
      (path) =>
        (path.startsWith(`${now}content.`) || path.startsWith(`${old}.`)) &&
        !/\.(rtf|txt|comments|links|styles|xml)$/.test(path),
    );
    return {
      body: resolved.markdown,
      synopsis: ((await text(`${now}synopsis.txt`)) || (await text(`${old}_synopsis.txt`))).trim(),
      notes: [
        ...resolved.comments.map((comment) => ({ quote: comment.quote, body: comment.text })),
        // A comment whose words are gone is still the writer's.
        ...[...said.values()]
          .filter((entry) => !placed.has(entry.note.text.trim()))
          .map((entry) => ({ quote: "", body: entry.note.text })),
        ...inline,
        ...(aside ? [{ quote: "", body: aside }] : []),
      ],
      other: file ?? null,
    };
  };

  const left: string[] = [];
  const scene = async (item: Item): Promise<ImportedScene[]> => {
    const page = await read(item);
    const inside: ImportedScene[] = [];
    for (const part of item.children) inside.push(...(await scene(part)));
    if (page.other && !page.body) {
      left.push(item.title || "Untitled file");
      return inside;
    }
    const empty = !page.body && !page.synopsis && !page.notes.length;
    // A folder that only holds other pages is not a scene of its own.
    if (empty && item.children.length) return inside;
    const labels = [item.label, item.compiled ? "" : "Not in compile"].filter(Boolean);
    return [
      {
        title: item.title || "Untitled scene",
        body: page.body,
        synopsis: page.synopsis,
        status: item.status,
        labels,
        notes: page.notes,
      },
      ...inside,
    ];
  };

  const chapters: ImportedChapter[] = [];
  const add = (title: string, scenes: ImportedScene[], synopsis = "") => {
    chapters.push({
      title: title || "Untitled chapter",
      body: scenes
        .map((item) => item.body)
        .filter(Boolean)
        .join("\n\n***\n\n"),
      scenes: scenes.length ? scenes : [{ title: "Scene 1", body: "" }],
      ...(synopsis ? { synopsis } : {}),
    });
  };
  const holds = (item: Item): boolean => item.children.length > 0 || item.type === "Folder";
  /** A folder of folders is a part. Its name goes in front of its first chapter. */
  const manuscript = async (items: Item[], part = ""): Promise<void> => {
    let waiting = part;
    const named = (title: string) => {
      const whole = waiting ? `${waiting}: ${title}` : title;
      waiting = "";
      return whole;
    };
    for (const item of items) {
      if (item.children.some(holds)) {
        const page = await read(item);
        if (page.body) add(named(item.title), await scene({ ...item, children: [] }));
        await manuscript(item.children, page.body ? "" : named(item.title));
        continue;
      }
      if (item.children.length) {
        const page = await read(item);
        const own = page.body || page.notes.length ? await scene({ ...item, children: [] }) : [];
        const inner: ImportedScene[] = [];
        for (const entry of item.children) inner.push(...(await scene(entry)));
        add(named(item.title), [...own, ...inner], own.length ? "" : page.synopsis);
        continue;
      }
      const scenes = await scene(item);
      if (scenes.length) add(named(item.title), scenes);
    }
  };

  const library: LibraryDocInput[] = [];
  const entries: ScrivenerEntry[] = [];
  const shelve = async (
    items: Item[],
    tags: string[],
    kind: ScrivenerEntry["entryType"] | null,
  ) => {
    for (const item of items) {
      if (item.type === "TrashFolder") continue;
      if (!tags.length && FORMS.test(item.title)) {
        left.push(item.title);
        continue;
      }
      const page = await read(item);
      const notes = page.notes.map((note) => note.body);
      let body = [page.synopsis, page.body, ...notes].filter(Boolean).join("\n\n");
      if (page.other?.endsWith(".pdf")) {
        const pdf = await bytes(page.other);
        body = pdf ? await pdfToText(pdf).catch(() => "") : "";
        if (!body) left.push(item.title || "Untitled PDF");
      } else if (page.other && !page.body) left.push(item.title || "Untitled file");
      const title = item.title || "Untitled page";
      if (kind && (body || !item.children.length)) entries.push({ entryType: kind, title, body });
      else if (body) library.push({ title, tags, body: withoutEscapes(body), useInChat: false });
      const next = CHARACTERS.test(title) ? "character" : PLACES.test(title) ? "place" : kind;
      await shelve(item.children, [...tags, title], next);
    }
  };

  const draft = top.find((item) => item.type === "DraftFolder");
  if (draft) await manuscript(draft.children);
  await shelve(
    top.filter((item) => item !== draft),
    [],
    null,
  );
  const fileName = binder.slice(base.length).replace(/\.scrivx$/i, "");
  return { title: fileName || "Imported book", chapters, library, entries, left };
}

/** Style codes that Scrivener 3 writes into the text: <$Scr_Ps::0> and <!$Scr_Ps::0>. */
const CODES = /&lt;!?\$Scr_\w+::\d+&gt;/g;

function pageMarkdown(html: string): string {
  return htmlToMarkdown(html.replace(CODES, ""));
}

/** A note's words: RTF or plain, with no Markdown to show in a small box. */
function pageText(source: string): string {
  if (!source.trim().startsWith("{\\rtf")) return source.trim();
  return readRtf(source)
    .replace(CODES, "")
    .replace(/<\/p>|<br\/>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A picked .scriv folder. */
export function filesFromFolder(list: Iterable<File>): ProjectFiles {
  const files: ProjectFiles = new Map();
  for (const file of list)
    files.set(file.webkitRelativePath || file.name, () => file.arrayBuffer());
  return files;
}

/** A zipped .scriv folder, such as Scrivener's own backups. */
export async function filesFromZip(data: ArrayBuffer): Promise<ProjectFiles> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data);
  const files: ProjectFiles = new Map();
  zip.forEach((path, entry) => {
    if (!entry.dir) files.set(path.replace(/\\/g, "/"), () => entry.async("arraybuffer"));
  });
  return files;
}
