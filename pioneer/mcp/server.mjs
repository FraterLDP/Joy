import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const TOKEN_HEADER = "authorization";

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
      if (!body || typeof body !== "object" || !("id" in body)) {
        // A notification (or a reply) gets no JSON-RPC answer, only an acknowledgement.
        response.writeHead(202);
        response.end();
        return;
      }
      const result = handle(project, write, body);
      const reply =
        result === undefined
          ? { jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } }
          : { jsonrpc: "2.0", id: body.id, result };
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(reply));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function handle(project, write, message) {
  if (message.method === "initialize") {
    return {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "joy", version: "0.1.0" },
    };
  }
  if (message.method === "tools/list") {
    return {
      tools: [
        tool("search_canon", "Find canon entries by words in the title or body.", {
          query: { type: "string" },
        }),
        tool("get_entry", "Read one canon entry.", { id: { type: "string" } }),
        tool("get_scene", "Read one scene.", { id: { type: "string" } }),
        tool("get_outline", "Read the beat sheet.", {}),
        tool("list_timelines", "Read timeline events.", {}),
        tool("list_continuity_issues", "Read continuity notes saved with the project.", {}),
        tool("propose_canon_update", "Suggest a canon entry. The writer accepts or rejects it.", {
          title: { type: "string" },
          body: { type: "string" },
        }),
        tool("propose_note", "Suggest a margin note. The writer accepts or rejects it.", {
          quote: { type: "string" },
          body: { type: "string" },
        }),
      ],
    };
  }
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    const text = callTool(project, write, name, args);
    return { content: [{ type: "text", text }] };
  }
  if (message.method === "ping") return {};
  return undefined;
}

function callTool(project, write, name, args) {
  const docs = readDocs(project);
  if (name === "search_canon") {
    const query = String(args.query ?? "").toLowerCase();
    return docs
      .filter(
        (doc) => doc.kind === "canon" && `${doc.title}\n${doc.body}`.toLowerCase().includes(query),
      )
      .map((doc) => `${doc.title} (${doc.id})`)
      .join("\n");
  }
  if (name === "get_entry" || name === "get_scene") {
    const kind = name === "get_entry" ? "canon" : "scene";
    const doc = docs.find((item) => item.id === args.id && item.kind === kind);
    return doc ? `${doc.title}\n${doc.body}` : "Not found.";
  }
  if (name === "get_outline")
    return readJson(path.join(project, "plot", "board.json")) || "No beat sheet yet.";
  if (name === "list_timelines")
    return readJson(path.join(project, "timelines")) || "No timelines yet.";
  if (name === "list_continuity_issues") {
    return readJson(path.join(project, "continuity", "state.json")) || "No continuity notes yet.";
  }
  if (name === "propose_canon_update" || name === "propose_note") {
    if (!write) return "Write access is off. This connector is read-only.";
    const file = path.join(project, ".joy", "suggestions.json");
    mkdirSync(path.dirname(file), { recursive: true });
    const current = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { items: [] };
    current.items.push({
      id: `${Date.now()}`,
      kind: name === "propose_note" ? "note" : "canon",
      title: String(args.title ?? args.quote ?? "Suggestion"),
      body: String(args.body ?? ""),
      status: "open",
    });
    writeFileSync(file, JSON.stringify(current, null, 2));
    return "Saved as a suggestion. The writer accepts or rejects it in Joy.";
  }
  return "Unknown tool.";
}

function tool(name, description, properties) {
  return { name, description, inputSchema: { type: "object", properties } };
}

function readDocs(project) {
  const found = [];
  walk(project, found);
  return found;
}

function walk(dir, found) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name === ".joy" || name === "node_modules") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, found);
    else if (name.endsWith(".md")) {
      const text = readFileSync(full, "utf8");
      const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
      if (!match) continue;
      const id = /(?:^|\n)id:\s*"?([^"\n]+)"?/.exec(match[1])?.[1] ?? "";
      const kind = /(?:^|\n)kind:\s*"?([^"\n]+)"?/.exec(match[1])?.[1] ?? "";
      const title = /(?:^|\n)title:\s*"?([^"\n]+)"?/.exec(match[1])?.[1] ?? "";
      found.push({ id, kind, title, body: match[2].trim() });
    }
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

if (process.argv[1] && process.argv[1].endsWith("server.mjs")) {
  const token = process.env.JOY_MCP_TOKEN;
  const project = process.env.JOY_PROJECT;
  if (!token || !project) {
    console.error("Set JOY_MCP_TOKEN and JOY_PROJECT.");
    process.exit(1);
  }
  const port = Number(process.env.JOY_MCP_PORT || 47321);
  const write = process.env.JOY_MCP_WRITE === "1";
  startServer({ project, token, port, write }).then(() => {
    console.log(`Joy connector on 127.0.0.1:${port}`);
  });
}
