import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
  renameSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const TOKEN_HEADER = "authorization";
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = [
  "You are helping a novelist with their book in Joy, their writing app.",
  "Read before you answer: get_binder lists the series, books, chapters and scenes with their ids;",
  "get_scene, get_chapter and search_manuscript read the manuscript; search_canon and get_entry read the world notes.",
  "You never change the manuscript yourself. Every change is a suggestion the writer accepts or rejects in Joy:",
  "propose_scene_edit for revisions, propose_new_scene for new scenes, propose_canon_update, propose_note,",
  "propose_plot_card and propose_timeline_event for the rest.",
  "For propose_scene_edit, copy each 'find' passage exactly from get_scene, including Markdown marks such as *italics*,",
  "and keep each passage short but long enough to appear only once in the scene.",
].join(" ");

/**
 * The connector, over HTTP on this computer. Joy's "Start connector" button runs this.
 * `project` may be a path or a function that returns the open project's path.
 */
export function startServer({ project, token, port = 47321, write = false, host = "127.0.0.1" }) {
  if (!token) throw new Error("The connector needs a token.");
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("The connector listens on this computer only.");
  }
  const server = createServer((request, response) => {
    const remote = request.socket.remoteAddress ?? "";
    if (remote !== "127.0.0.1" && remote !== "::1" && remote !== "::ffff:127.0.0.1") {
      response.writeHead(403);
      response.end("This connector is local.");
      return;
    }
    const header = String(request.headers[TOKEN_HEADER] ?? "");
    if (header !== `Bearer ${token}`) {
      response.writeHead(401);
      response.end("Missing token.");
      return;
    }
    if (request.url !== "/mcp") {
      response.writeHead(404);
      response.end();
      return;
    }
    if (request.method !== "POST") {
      // No server-sent event stream: clients fall back to plain POST replies.
      response.writeHead(405, { allow: "POST" });
      response.end();
      return;
    }
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        response.writeHead(400);
        response.end();
        return;
      }
      const reply = respond(project, write, body);
      if (!reply) {
        // A notification (or a reply) gets no JSON-RPC answer, only an acknowledgement.
        response.writeHead(202);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(reply));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

/**
 * The connector over standard input and output, one JSON-RPC message per line.
 * Claude Desktop starts it this way, so no port or token is involved.
 */
export function serveStdio({
  project,
  write = false,
  input = process.stdin,
  output = process.stdout,
}) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      output.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      return;
    }
    const messages = Array.isArray(message) ? message : [message];
    for (const item of messages) {
      const reply = respond(project, write, item);
      if (reply) output.write(`${JSON.stringify(reply)}\n`);
    }
  });
  return lines;
}

/** One JSON-RPC message in, one reply out (or nothing for a notification). */
export function respond(project, write, message) {
  if (!message || typeof message !== "object" || !("id" in message) || !message.method) {
    return null;
  }
  let result;
  try {
    result = handle(resolveProject(project), write, message);
  } catch (error) {
    return {
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
    };
  }
  return result === undefined
    ? { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } }
    : { jsonrpc: "2.0", id: message.id, result };
}

function resolveProject(project) {
  return typeof project === "function" ? project() : project;
}

function handle(project, write, message) {
  if (message.method === "initialize") {
    const asked = message.params?.protocolVersion;
    return {
      protocolVersion: PROTOCOLS.includes(asked) ? asked : "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "joy", version: "0.2.0" },
      instructions: INSTRUCTIONS,
    };
  }
  if (message.method === "tools/list") return { tools: TOOLS };
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    if (!project) {
      return text(
        sealedProject
          ? "The project open in Joy is set to Never use AI, so Joy doesn't share it."
          : "No project is open in Joy. Open your project in Joy Pioneer, then ask again.",
        true,
      );
    }
    if (projectInSanctuary(project)) {
      return text("The project open in Joy is set to Never use AI, so Joy doesn't share it.", true);
    }
    try {
      return callTool(project, write, name, args);
    } catch (error) {
      return text(error instanceof Error ? error.message : String(error), true);
    }
  }
  if (message.method === "ping") return {};
  return undefined;
}

function text(value, isError = false) {
  return isError
    ? { content: [{ type: "text", text: value }], isError: true }
    : { content: [{ type: "text", text: value }] };
}

const str = (description) => ({ type: "string", description });
const num = (description) => ({ type: "integer", description });

export const TOOLS = [
  tool(
    "get_binder",
    "List the open project: its series, books, chapters and scenes in order, with ids and word counts. Start here.",
    {},
  ),
  tool("get_scene", "Read one scene's text (Markdown).", { id: str("Scene id from get_binder.") }, [
    "id",
  ]),
  tool(
    "get_chapter",
    "Read every scene in a chapter, in order.",
    { id: str("Chapter id from get_binder.") },
    ["id"],
  ),
  tool(
    "search_manuscript",
    "Find scenes that contain words or a phrase. Returns scene ids with a short excerpt.",
    { query: str("Words to look for.") },
    ["query"],
  ),
  tool(
    "search_canon",
    "Find canon (world) entries by words in the title, aliases, fields or body. An empty query lists them all.",
    { query: str("Words to look for.") },
  ),
  tool("get_entry", "Read one canon entry with its fields.", { id: str("Entry id.") }, ["id"]),
  tool("get_outline", "Read the plot board: plotlines and cards.", {}),
  tool("list_timelines", "Read timeline events.", {}),
  tool("list_continuity_issues", "Read continuity notes saved with the project.", {}),
  tool(
    "list_suggestions",
    "List the suggestions you or others made and whether the writer accepted, rejected or has not reviewed them.",
    {},
  ),
  tool(
    "propose_scene_edit",
    "Suggest a revision to one scene as find-and-replace passages. Each 'find' must be copied exactly from get_scene and appear once. An empty 'replace' deletes the passage; to add text, find the sentence before it and repeat that sentence with the new text after it. The writer sees the changes marked and accepts or rejects each one.",
    {
      scene_id: str("Scene id."),
      summary: str("One line saying what the revision does."),
      edits: {
        type: "array",
        description: "The changes, in reading order.",
        items: {
          type: "object",
          properties: { find: str("Exact passage now in the scene."), replace: str("New text.") },
          required: ["find", "replace"],
        },
      },
    },
    ["scene_id", "edits"],
  ),
  tool(
    "propose_new_scene",
    "Suggest a new scene in a chapter. The writer accepts or rejects it.",
    {
      chapter_id: str("Chapter id from get_binder."),
      title: str("Scene title."),
      body: str("The scene text, in Markdown."),
      after_scene_id: str("Optional: place it after this scene. Otherwise it goes at the end."),
    },
    ["chapter_id", "title", "body"],
  ),
  tool(
    "propose_canon_update",
    "Suggest a new canon entry, or new text for an existing one (give entry_id). The writer accepts or rejects it.",
    {
      title: str("Entry name."),
      body: str("Entry text."),
      entry_type: str(
        "character, place, faction, deity, item, creature, culture, religion, magic, event or lore.",
      ),
      entry_id: str("Optional: the entry to replace the text of."),
    },
    ["title", "body"],
  ),
  tool(
    "propose_note",
    "Suggest a margin note on a scene. The writer accepts or rejects it.",
    {
      scene_id: str("Scene id. Without it, the note goes on whichever scene the writer has open."),
      quote: str("The words the note is about."),
      body: str("The note."),
    },
    ["body"],
  ),
  tool(
    "propose_plot_card",
    "Suggest a card for the plot board, such as a beat. The writer accepts or rejects it.",
    {
      title: str("Card title."),
      goal: str("What the scene or beat is for."),
      conflict: str("What stands in the way."),
      chapter_id: str("Optional chapter id."),
      plotline: str("Optional plotline name; the first plotline is used if it is not found."),
    },
    ["title"],
  ),
  tool(
    "propose_timeline_event",
    "Suggest an event on a timeline. The writer accepts or rejects it.",
    {
      title: str("Event title."),
      summary: str("What happens."),
      year: num("Year in the story calendar."),
      month: num("Month, from 1."),
      day: num("Day, from 1."),
      timeline_id: str("Optional timeline id; the first timeline is used otherwise."),
    },
    ["title", "year"],
  ),
];

function tool(name, description, properties, required = []) {
  const inputSchema = { type: "object", properties };
  if (required.length) inputSchema.required = required;
  return { name, description, inputSchema };
}

function callTool(project, write, name, args) {
  if (name === "get_binder") return text(binderText(project));
  if (name === "get_scene") {
    const scene = readProject(project).nodes.find((node) => node.id === args.id);
    if (!scene || scene.kind !== "scene") return text(`No scene with id ${args.id}.`, true);
    return text(sceneText(scene));
  }
  if (name === "get_chapter") {
    const { nodes } = readProject(project);
    const chapter = nodes.find((node) => node.id === args.id && node.kind === "chapter");
    if (!chapter) return text(`No chapter with id ${args.id}.`, true);
    if (chapter.sealed)
      return text(
        `# ${chapter.title} (${chapter.id})\n\n(Set to Never use AI. Joy doesn't share this chapter.)`,
      );
    const scenes = childrenOf(nodes, chapter.id);
    return text(
      [`# ${chapter.title} (${chapter.id})`, ...scenes.map(sceneText)].join("\n\n---\n\n") ||
        "This chapter has no scenes.",
    );
  }
  if (name === "search_manuscript") {
    const query = String(args.query ?? "")
      .trim()
      .toLowerCase();
    if (!query) return text("Give some words to look for.", true);
    const hits = readProject(project)
      .nodes.filter((node) => node.kind === "scene" && node.body.toLowerCase().includes(query))
      .map((node) => `${node.title} (${node.id}): …${excerpt(node.body, query)}…`);
    return text(hits.join("\n") || "No scene contains that.");
  }
  if (name === "search_canon") {
    const query = String(args.query ?? "")
      .trim()
      .toLowerCase();
    const found = readCanon(project).filter((entry) =>
      !query
        ? true
        : [entry.title, entry.aliases.join(" "), entry.body, ...entry.fields.map((f) => f.value)]
            .join("\n")
            .toLowerCase()
            .includes(query),
    );
    return text(
      found.map((entry) => `${entry.title} [${entry.entryType}] (${entry.id})`).join("\n") ||
        "No canon entry matches.",
    );
  }
  if (name === "get_entry") {
    const entry = readCanon(project).find((item) => item.id === args.id);
    if (!entry) return text(`No canon entry with id ${args.id}.`, true);
    const lines = [`${entry.title} [${entry.entryType}] (${entry.id})`];
    if (entry.aliases.length) lines.push(`Also called: ${entry.aliases.join(", ")}`);
    for (const field of entry.fields) if (field.value) lines.push(`${field.label}: ${field.value}`);
    if (entry.body) lines.push("", entry.body);
    return text(lines.join("\n"));
  }
  if (name === "get_outline") {
    return text(readJson(path.join(project, "plot", "board.json")) || "No plot board yet.");
  }
  if (name === "list_timelines") {
    return text(readJson(path.join(project, "timelines")) || "No timelines yet.");
  }
  if (name === "list_continuity_issues") {
    return text(
      readJson(path.join(project, "continuity", "state.json")) || "No continuity notes yet.",
    );
  }
  if (name === "list_suggestions") {
    const items = loadSuggestions(project).items;
    return text(
      items.map((item) => `${item.status}: ${item.kind} · ${item.title} (${item.id})`).join("\n") ||
        "No suggestions yet.",
    );
  }
  if (name.startsWith("propose_")) {
    if (!write) {
      return text(
        "Suggestions are turned off. The writer can allow them in Joy under Settings, Claude Desktop.",
        true,
      );
    }
    const item = proposal(project, name, args);
    if (typeof item === "string") return text(item, true);
    const file = loadSuggestions(project);
    file.items.push(item);
    saveSuggestions(project, file);
    return text(
      `Sent to Joy as a suggestion (${item.id}). The writer accepts or rejects it there.`,
    );
  }
  return text(`Unknown tool ${name}.`, true);
}

/** Builds a suggestion from a propose_* call, or returns why it can't. */
function proposal(project, name, args) {
  const base = { id: randomUUID(), status: "open", created: new Date().toISOString() };
  const { nodes } = readProject(project);
  if (name === "propose_scene_edit") {
    const scene = nodes.find((node) => node.id === args.scene_id && node.kind === "scene");
    if (!scene) return `No scene with id ${args.scene_id}. Use get_binder for ids.`;
    if (scene.sealed)
      return "That scene is in a chapter set to Never use AI. Joy doesn't share it.";
    const edits = Array.isArray(args.edits) ? args.edits : [];
    if (!edits.length) return "Give at least one edit.";
    const clean = [];
    for (const [index, edit] of edits.entries()) {
      const find = String(edit?.find ?? "");
      const replace = String(edit?.replace ?? "");
      if (!find) return `Edit ${index + 1} has no 'find' passage.`;
      const count = occurrences(scene.body, find);
      if (count === 0) {
        return `Edit ${index + 1}: the passage was not found in the scene. Copy it exactly from get_scene, including Markdown marks. Passage: ${find.slice(0, 120)}`;
      }
      if (count > 1) {
        return `Edit ${index + 1}: the passage appears ${count} times. Include more of the sentence so it appears once. Passage: ${find.slice(0, 120)}`;
      }
      if (find === replace) return `Edit ${index + 1} changes nothing.`;
      clean.push({ find, replace });
    }
    return {
      ...base,
      kind: "scene-edit",
      title: String(args.summary || `Revision to ${scene.title}`),
      body: "",
      sceneId: scene.id,
      sceneTitle: scene.title,
      baseHash: hash(scene.body),
      edits: clean,
    };
  }
  if (name === "propose_new_scene") {
    const chapter = nodes.find((node) => node.id === args.chapter_id && node.kind === "chapter");
    if (!chapter) return `No chapter with id ${args.chapter_id}. Use get_binder for ids.`;
    const after = args.after_scene_id ? String(args.after_scene_id) : null;
    if (after && !nodes.some((node) => node.id === after && node.parent === chapter.id)) {
      return `Scene ${after} is not in that chapter.`;
    }
    if (!String(args.body ?? "").trim()) return "The new scene has no text.";
    return {
      ...base,
      kind: "scene-new",
      title: String(args.title || "New scene"),
      body: String(args.body),
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      afterSceneId: after,
    };
  }
  if (name === "propose_canon_update") {
    const entryId = args.entry_id ? String(args.entry_id) : null;
    if (entryId && !readCanon(project).some((entry) => entry.id === entryId)) {
      return `No canon entry with id ${entryId}.`;
    }
    return {
      ...base,
      kind: "canon",
      title: String(args.title || "Suggestion"),
      body: String(args.body ?? ""),
      entryType: args.entry_type ? String(args.entry_type).toLowerCase() : null,
      entryId,
    };
  }
  if (name === "propose_note") {
    const sceneId = args.scene_id ? String(args.scene_id) : null;
    if (sceneId && !nodes.some((node) => node.id === sceneId && node.kind === "scene")) {
      return `No scene with id ${sceneId}.`;
    }
    return {
      ...base,
      kind: "note",
      title: String(args.quote || args.title || "Suggestion"),
      body: String(args.body ?? ""),
      sceneId,
    };
  }
  if (name === "propose_plot_card") {
    return {
      ...base,
      kind: "plot-card",
      title: String(args.title || "New card"),
      body: String(args.goal ?? ""),
      conflict: String(args.conflict ?? ""),
      chapterId: args.chapter_id ? String(args.chapter_id) : null,
      plotline: args.plotline ? String(args.plotline) : null,
    };
  }
  if (name === "propose_timeline_event") {
    const year = Number(args.year);
    if (!Number.isFinite(year)) return "Give the year as a number.";
    return {
      ...base,
      kind: "timeline-event",
      title: String(args.title || "Event"),
      body: String(args.summary ?? ""),
      timelineId: args.timeline_id ? String(args.timeline_id) : null,
      year: Math.trunc(year),
      month: Math.max(1, Math.trunc(Number(args.month) || 1)),
      day: Math.max(1, Math.trunc(Number(args.day) || 1)),
    };
  }
  return `Unknown suggestion ${name}.`;
}

function occurrences(haystack, needle) {
  let count = 0;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) return count;
    count += 1;
    from = at + needle.length;
  }
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function excerpt(body, query) {
  const at = body.toLowerCase().indexOf(query);
  return body
    .slice(Math.max(0, at - 60), at + query.length + 60)
    .replace(/\s+/g, " ")
    .trim();
}

function sceneText(scene) {
  if (scene.sealed)
    return `## ${scene.title} (${scene.id})\n\n(Set to Never use AI. Joy doesn't share this chapter.)`;
  return `## ${scene.title} (${scene.id})\n\n${scene.body || "(empty)"}`;
}

function childrenOf(nodes, parentId) {
  return nodes
    .filter((node) => node.parent === parentId)
    .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
}

function binderText(project) {
  const { name, nodes } = readProject(project);
  const lines = [`Project: ${name}`];
  const walkTree = (parentId, depth) => {
    for (const node of childrenOf(nodes, parentId)) {
      const words = node.sealed ? ", sealed" : node.kind === "scene" ? `, ${node.words} words` : "";
      lines.push(`${"  ".repeat(depth)}- ${node.kind}: ${node.title} (${node.id}${words})`);
      walkTree(node.id, depth + 1);
    }
  };
  walkTree(null, 0);
  if (lines.length === 1) lines.push("No series or scenes yet.");
  return lines.join("\n");
}

// --- Reading the project folder ---------------------------------------------------------

function readManifest(project) {
  return (
    readJsonFile(path.join(project, "joy.project.json")) ??
    readJsonFile(path.join(project, "joy.json")) ??
    {}
  );
}

/** Sanctuary turned on for the whole project, read from the project itself. */
function projectInSanctuary(project) {
  return readManifest(project).ai?.sanctuary === true;
}

export function readProject(project) {
  const manifest = readManifest(project);
  const sealedChapters = new Set(
    Array.isArray(manifest.ai?.sealedChapters) ? manifest.ai.sealedChapters.map(String) : [],
  );
  const nodes = [];
  walk(path.join(project, "series"), (file) => {
    const doc = readFront(file);
    if (!doc || !["series", "book", "chapter", "scene"].includes(doc.front.kind)) return;
    nodes.push({
      id: doc.front.id,
      kind: doc.front.kind,
      title: doc.front.title || "Untitled",
      parent: doc.front.parent || null,
      order: Number(doc.front.order) || 0,
      words: Number(doc.front.words) || 0,
      body: doc.body,
    });
  });
  // Older or hand-made projects may keep scenes elsewhere; take any scene file with front matter.
  if (!nodes.length) {
    walk(project, (file) => {
      const doc = readFront(file);
      if (doc?.front.kind !== "scene") return;
      nodes.push({
        id: doc.front.id,
        kind: "scene",
        title: doc.front.title || "Untitled",
        parent: doc.front.parent || null,
        order: Number(doc.front.order) || 0,
        words: Number(doc.front.words) || 0,
        body: doc.body,
      });
    });
  }
  // A chapter sealed in Sanctuary, and its scenes, keep their titles but never their text.
  for (const node of nodes) {
    const sealed =
      (node.kind === "chapter" && sealedChapters.has(node.id)) ||
      (node.kind === "scene" && sealedChapters.has(node.parent));
    if (sealed) {
      node.sealed = true;
      node.body = "";
    }
  }
  return { name: manifest.name || path.basename(project), nodes };
}

function readCanon(project) {
  const entries = [];
  walk(project, (file) => {
    const doc = readFront(file);
    if (doc?.front.kind !== "canon") return;
    entries.push({
      id: doc.front.id,
      title: doc.front.title || "Untitled",
      entryType: doc.front.entryType || doc.front.entry_type || "lore",
      aliases: doc.lists.aliases ?? [],
      fields: doc.fields,
      body: doc.body,
    });
  });
  return entries.sort((a, b) => a.title.localeCompare(b.title));
}

function walk(dir, visit) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === ".joy" || name === "node_modules" || name === "snapshots") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, visit);
    else if (name.endsWith(".md")) visit(full);
  }
}

/** Reads the small part of YAML front matter that Joy writes: scalars, lists and the fields list. */
export function readFront(file) {
  const raw = readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw);
  if (!match) return null;
  const front = {};
  const lists = {};
  const fields = [];
  let listKey = null;
  let field = null;
  for (const line of match[1].split("\n")) {
    const top = /^([A-Za-z_][\w-]*):\s?(.*)$/.exec(line);
    if (top) {
      listKey = null;
      field = null;
      const [, key, value] = top;
      if (value === "" || value === "[]") {
        listKey = key;
        lists[key] = [];
      } else {
        front[key] = scalar(value);
      }
      continue;
    }
    if (!listKey) continue;
    const item = /^\s*-\s+(?:([A-Za-z_][\w-]*):\s?(.*))?(.*)$/.exec(line);
    const nested = /^\s+([A-Za-z_][\w-]*):\s?(.*)$/.exec(line);
    if (item) {
      if (item[1] !== undefined) {
        field = { [item[1]]: scalar(item[2]) };
        if (listKey === "fields") fields.push(field);
      } else {
        field = null;
        lists[listKey].push(String(scalar(item[3])));
      }
    } else if (nested && field) {
      field[nested[1]] = scalar(nested[2]);
    }
  }
  return {
    front,
    lists,
    fields: fields.map((item) => ({
      key: String(item.key ?? ""),
      label: String(item.label ?? item.key ?? ""),
      value: String(item.value ?? ""),
    })),
    body: match[2].replace(/\n$/, "").trim(),
  };
}

function scalar(value) {
  const trimmed = String(value ?? "").trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  if (trimmed === "null" || trimmed === "~") return "";
  return trimmed;
}

function readJsonFile(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function readJson(target) {
  if (!existsSync(target)) return "";
  if (statSync(target).isDirectory()) {
    return readdirSync(target)
      .filter((name) => name.endsWith(".json"))
      .map((name) => readFileSync(path.join(target, name), "utf8"))
      .join("\n");
  }
  return readFileSync(target, "utf8");
}

function suggestionsFile(project) {
  return path.join(project, ".joy", "suggestions.json");
}

function loadSuggestions(project) {
  const loaded = readJsonFile(suggestionsFile(project));
  return { items: Array.isArray(loaded?.items) ? loaded.items : [] };
}

function saveSuggestions(project, file) {
  const target = suggestionsFile(project);
  mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(file, null, 2));
  // Rename over the old file so Joy never reads half a file.
  renameSync(temp, target);
}

let sealedProject = false;

/** Claude Desktop passes JOY_CURRENT: a file Joy keeps up to date with the open project. */
export function projectFromPointer(pointer) {
  if (!pointer) return null;
  const current = readJsonFile(pointer);
  sealedProject = current?.sealed === true;
  return typeof current?.path === "string" && existsSync(current.path) ? current.path : null;
}

function projectFromEnv() {
  if (process.env.JOY_PROJECT) return process.env.JOY_PROJECT;
  return projectFromPointer(process.env.JOY_CURRENT);
}

const entry = process.argv[1] ? path.basename(process.argv[1]) : "";
if (entry === "server.mjs") {
  const write = process.env.JOY_MCP_WRITE === "1";
  if (process.argv.includes("--stdio")) {
    serveStdio({ project: projectFromEnv, write });
  } else {
    const token = process.env.JOY_MCP_TOKEN;
    const project = process.env.JOY_PROJECT;
    if (!token || !project) {
      console.error("Set JOY_MCP_TOKEN and JOY_PROJECT.");
      process.exit(1);
    }
    const port = Number(process.env.JOY_MCP_PORT || 47321);
    startServer({ project, token, port, write }).then(() => {
      console.log(`Joy connector on 127.0.0.1:${port}`);
    });
  }
}
