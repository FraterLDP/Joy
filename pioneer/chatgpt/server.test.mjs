import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const sceneDir = "series/series-1/books/book-1/chapters/chapter-1/scenes";
const sceneText = "The harbor lamp stayed lit.\n";
const entry = fileURLToPath(new URL("./server.mjs", import.meta.url));

function result(response) {
  assert.equal(response.content[0].type, "text");
  return JSON.parse(response.content[0].text);
}

test("reads only the selected Joy project's permitted scenes and canon over MCP stdio", async (t) => {
  const fixture = mkdtempSync(path.join(tmpdir(), "joy-chatgpt-"));
  const root = path.join(fixture, "Joy Sample");
  const outside = path.join(fixture, "private.md");
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  function write(relative, contents) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  function manifest(ai, id = "project-1") {
    write("joy.project.json", JSON.stringify({ formatVersion: 1, id, ai }));
  }
  manifest(undefined);
  write(
    `${sceneDir}/scene-1.md`,
    `\uFEFF---\r\nid: scene-1\r\nkind: scene\r\ntitle: 'The "Harbor"'\r\n---\r\n${sceneText}`,
  );
  write(
    `${sceneDir}/scene-2.md`,
    `---\nid: scene-2\nkind: scene\ntitle: Longer entry\n---\n${"🦉".repeat(12001)}\n`,
  );
  write(
    "canon/places/port.md",
    "---\nid: port\nkind: canon\ntitle: The Harbor\n---\nThe dock was rebuilt.\n",
  );
  write(
    "canon/places/secret.md",
    "---\nid: secret\nkind: canon\ntitle: Harbor secret\nsecret: true\n---\nPrivate reveal.\n",
  );
  write(
    "canon/places/spoiler.md",
    "---\nid: spoiler\nkind: canon\ntitle: Harbor spoiler\nspoilerLevel: 1\n---\nPrivate reveal.\n",
  );
  write(".joy/side.md", "---\nid: side\nkind: scene\ntitle: Harbor notes\n---\nPrivate notes.\n");
  writeFileSync(
    outside,
    "---\nid: private\nkind: canon\ntitle: Harbor private file\n---\nOutside file.\n",
  );
  if (process.platform !== "win32")
    symlinkSync(outside, path.join(root, "canon/places/private.md"));

  const client = new Client({ name: "joy-connector-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { JOY_CHATGPT_PROJECT: root },
  });
  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.name, "joy-chatgpt");
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [
      "joy_read_document",
      "joy_search_project",
    ]);
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint === true));

    const search = (query, kind) =>
      client.callTool({ name: "joy_search_project", arguments: { query, kind } });
    const read = (kind, id, offset) =>
      client.callTool({ name: "joy_read_document", arguments: { kind, id, offset } });
    assert.deepEqual(
      result(await search("harbor"))
        .matches.map(({ id }) => id)
        .sort(),
      ["port", "scene-1"],
    );
    assert.deepEqual(
      result(await search("harbor", "canon")).matches.map(({ id }) => id),
      ["port"],
    );
    const scene = result(await read("scene", "scene-1"));
    assert.equal(scene.title, 'The "Harbor"');
    assert.equal(scene.text, sceneText.trimEnd());
    assert.doesNotMatch(JSON.stringify(scene), /Joy Sample/);
    assert.equal(result(await read("scene", "scene-2")).nextOffset, 12000);
    assert.equal(result(await read("scene", "scene-2", 12000)).text, "🦉");
    assert.deepEqual(result(await search("private reveal")).matches, []);
    assert.equal((await read("canon", "secret")).isError, true);
    assert.equal((await read("canon", "../private")).isError, true);

    manifest({ context: { bookIds: [], entryIds: ["port"] } });
    assert.deepEqual(
      result(await search("harbor")).matches.map(({ id }) => id),
      ["port"],
    );
    manifest({ sanctuary: true });
    assert.match(result(await search("harbor")).error, /Never use AI/);
    manifest(undefined, "different-project");
    assert.match(result(await read("scene", "scene-1")).error, /changed/);
  } finally {
    await client.close();
  }
});
