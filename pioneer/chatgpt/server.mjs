import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { openProject, ProjectAccessError } from "./project.mjs";

const kind = z.enum(["scene", "canon"]);
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const excerptLength = 12000;

function textResult(value, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : {}),
  };
}

function projectTool(action) {
  return (args) => {
    try {
      return textResult(action(args));
    } catch (error) {
      return textResult(
        {
          error:
            error instanceof ProjectAccessError
              ? error.message
              : "Joy could not read the selected project. Check its folder and try again.",
        },
        true,
      );
    }
  };
}

export function createServer(project) {
  const server = new McpServer({ name: "joy-chatgpt", version: "0.1.0" });

  server.registerTool(
    "joy_search_project",
    {
      title: "Search Joy",
      description:
        "Find scenes and public canon by a word or phrase in their title or text. Use the returned document kind and ID to read a match.",
      inputSchema: {
        query: z.string().trim().min(1).max(200),
        kind: kind.optional(),
      },
      annotations: readOnly,
    },
    projectTool(({ query, kind: filter }) => {
      const needle = query.toLowerCase();
      const matches = [];
      for (const { id, kind, title, body } of project.readDocuments(filter)) {
        if (!title.toLowerCase().includes(needle) && !body.toLowerCase().includes(needle)) continue;
        if (matches.length === 25) return { matches, truncated: true };
        matches.push({ id, kind, title: title.slice(0, 300) });
      }
      return { matches, truncated: false };
    }),
  );

  server.registerTool(
    "joy_read_document",
    {
      title: "Read from Joy",
      description:
        "Read one Joy scene or public canon entry using the kind and ID returned by Search Joy. Pass nextOffset as offset to read more.",
      inputSchema: {
        kind,
        id: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
        offset: z.number().int().nonnegative().optional(),
      },
      annotations: readOnly,
    },
    projectTool(({ kind, id, offset = 0 }) => {
      const [document] = project.readDocuments(kind, id);
      if (!document)
        throw new ProjectAccessError("That document is unavailable in the selected Joy project.");
      const characters = Array.from(document.body);
      const end = offset + excerptLength;
      return {
        id,
        kind,
        title: document.title.slice(0, 300),
        text: characters.slice(offset, end).join(""),
        nextOffset: end < characters.length ? end : null,
      };
    }),
  );

  return server;
}

async function main() {
  const server = createServer(openProject(process.env.JOY_CHATGPT_PROJECT));
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Joy could not start. Set JOY_CHATGPT_PROJECT to a valid Joy project folder.");
    process.exitCode = 1;
  });
}
