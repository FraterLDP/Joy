import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { startServer } from "./server.mjs";

async function call(port: number, token: string, method: string, params?: unknown) {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: response.status, body: await response.json() };
}

describe("local connector", () => {
  it("reads a project and refuses writes until they are allowed", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "joy-mcp-"));
    mkdirSync(path.join(root, "scenes"), { recursive: true });
    writeFileSync(
      path.join(root, "scenes", "one.md"),
      '---\nid: scene-1\nkind: scene\ntitle: "Scene 1"\n---\nThe lamp stayed lit.\n',
    );
    writeFileSync(
      path.join(root, "ada.md"),
      '---\nid: ada\nkind: canon\ntitle: "Ada"\n---\nShe keeps the lamp.\n',
    );
    const server = await startServer({ project: root, token: "desk-token", port: 0, write: false });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const denied = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST" });
    expect(denied.status).toBe(401);

    const scene = await call(port, "desk-token", "tools/call", {
      name: "get_scene",
      arguments: { id: "scene-1" },
    });
    expect(scene.body.result.content[0].text).toContain("The lamp stayed lit.");

    const found = await call(port, "desk-token", "tools/call", {
      name: "search_canon",
      arguments: { query: "lamp" },
    });
    expect(found.body.result.content[0].text).toContain("Ada");

    const refused = await call(port, "desk-token", "tools/call", {
      name: "propose_canon_update",
      arguments: { title: "Bram", body: "Mends nets." },
    });
    expect(refused.body.result.content[0].text).toContain("turned off");
    server.close();

    const writing = await startServer({ project: root, token: "desk-token", port: 0, write: true });
    const writingAddress = writing.address();
    const writingPort =
      typeof writingAddress === "object" && writingAddress ? writingAddress.port : 0;
    await call(writingPort, "desk-token", "tools/call", {
      name: "propose_note",
      arguments: { quote: "lamp", body: "Which lamp?" },
    });
    const suggestions = JSON.parse(
      readFileSync(path.join(root, ".joy", "suggestions.json"), "utf8"),
    );
    expect(suggestions.items[0].status).toBe("open");
    expect(readFileSync(path.join(root, "scenes", "one.md"), "utf8")).toContain(
      "The lamp stayed lit.",
    );
    expect(readFileSync(path.join(root, "scenes", "one.md"), "utf8")).not.toContain("Which lamp?");
    writing.close();
  });

  it("acknowledges notifications and refuses unknown methods", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "joy-mcp-"));
    const server = await startServer({ project: root, token: "desk-token", port: 0 });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const post = (body: unknown) =>
      fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { authorization: "Bearer desk-token", "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    const notified = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notified.status).toBe(202);
    expect(await notified.text()).toBe("");

    const ping = await call(port, "desk-token", "ping");
    expect(ping.body.result).toEqual({});

    const unknown = await call(port, "desk-token", "resources/list");
    expect(unknown.body.error.code).toBe(-32601);
    expect(unknown.body.result).toBeUndefined();

    const stream = await fetch(`http://127.0.0.1:${port}/mcp`, {
      headers: { authorization: "Bearer desk-token" },
    });
    expect(stream.status).toBe(405);
    server.close();
  });
});
