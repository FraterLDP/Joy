import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { projectFromPointer, readFront, respond, serveStdio, TOOLS } from "./server.mjs";

/** A project laid out the way Joy writes it. */
function project() {
  const root = mkdtempSync(path.join(tmpdir(), "joy-desktop-"));
  const doc = (rel: string, front: string, body = "") => {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `---\n${front}\n---\n${body}`);
  };
  writeFileSync(path.join(root, "joy.project.json"), JSON.stringify({ name: "Hallowed Veil" }));
  doc("series/s1/series.md", "id: s1\nkind: series\ntitle: The Hallowed Veil\norder: 0");
  doc("series/s1/books/b1/book.md", "id: b1\nkind: book\ntitle: Nemeton\nparent: s1\norder: 0");
  doc(
    "series/s1/books/b1/chapters/c1/chapter.md",
    "id: c1\nkind: chapter\ntitle: 'Chapter One'\nparent: b1\norder: 0",
  );
  doc(
    "series/s1/books/b1/chapters/c1/scenes/sc2.md",
    'id: sc2\nkind: scene\ntitle: "The \\"grove\\""\nparent: c1\norder: 1\nwords: 6',
    "Brigid lit the lamp. The lamp hissed.\n",
  );
  doc(
    "series/s1/books/b1/chapters/c1/scenes/sc1.md",
    "id: sc1\nkind: scene\ntitle: Arrival\nparent: c1\norder: 0\nwords: 9",
    "Maeve came down the hill.\n\nShe was *tired* and the rain was cold.\n",
  );
  doc(
    "canon/deity/brigid.md",
    [
      "id: brigid",
      "kind: canon",
      "title: Brigid",
      "entryType: deity",
      "aliases:",
      "- Bride",
      "fields:",
      "- key: domain",
      "  label: Domain",
      "  value: Fire and wells",
      "- key: signs",
      "  label: Signs and symbols",
      "  value: ''",
    ].join("\n"),
    "Keeper of the flame.\n",
  );
  return root;
}

const call = (root: string, write: boolean, name: string, args: Record<string, unknown> = {}) =>
  respond(root, write, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name, arguments: args },
  }) as { result: { content: { text: string }[]; isError?: boolean } };

const textOf = (reply: ReturnType<typeof call>) => reply.result.content[0].text;

function suggestions(root: string) {
  return JSON.parse(readFileSync(path.join(root, ".joy", "suggestions.json"), "utf8")).items;
}

describe("Claude Desktop connector", () => {
  it("lists the binder in order with ids and reads chapters and searches", () => {
    const root = project();
    const binder = textOf(call(root, false, "get_binder"));
    expect(binder).toContain("Project: Hallowed Veil");
    expect(binder).toContain("- series: The Hallowed Veil (s1)");
    expect(binder).toContain("    - chapter: Chapter One (c1)");
    expect(binder.indexOf("Arrival (sc1")).toBeLessThan(binder.indexOf('The "grove" (sc2'));

    const chapter = textOf(call(root, false, "get_chapter", { id: "c1" }));
    expect(chapter.indexOf("Maeve came down")).toBeLessThan(chapter.indexOf("Brigid lit"));

    expect(textOf(call(root, false, "search_manuscript", { query: "lamp" }))).toContain("(sc2)");
    expect(call(root, false, "get_scene", { id: "nope" }).result.isError).toBe(true);
  });

  it("reads canon fields and aliases", () => {
    const root = project();
    expect(textOf(call(root, false, "search_canon", { query: "bride" }))).toContain(
      "Brigid [deity] (brigid)",
    );
    const entry = textOf(call(root, false, "get_entry", { id: "brigid" }));
    expect(entry).toContain("Also called: Bride");
    expect(entry).toContain("Domain: Fire and wells");
    expect(entry).not.toContain("Signs and symbols");
    expect(entry).toContain("Keeper of the flame.");
  });

  it("checks scene edits against the scene before saving them", () => {
    const root = project();
    const missing = call(root, true, "propose_scene_edit", {
      scene_id: "sc1",
      edits: [{ find: "She was tired", replace: "She was weary" }],
    });
    expect(missing.result.isError).toBe(true);
    expect(textOf(missing)).toContain("not found");

    const twice = call(root, true, "propose_scene_edit", {
      scene_id: "sc2",
      edits: [{ find: "lamp", replace: "torch" }],
    });
    expect(textOf(twice)).toContain("appears 2 times");

    const sent = call(root, true, "propose_scene_edit", {
      scene_id: "sc1",
      summary: "Sharper arrival",
      edits: [
        { find: "came down the hill", replace: "stumbled down the hill" },
        { find: "She was *tired* and ", replace: "" },
      ],
    });
    expect(sent.result.isError).toBeUndefined();
    const [item] = suggestions(root);
    expect(item).toMatchObject({
      kind: "scene-edit",
      status: "open",
      sceneId: "sc1",
      sceneTitle: "Arrival",
      title: "Sharper arrival",
    });
    expect(item.edits).toHaveLength(2);
    expect(item.baseHash).toMatch(/^[0-9a-f]{16}$/);
    // The scene itself is untouched.
    expect(
      readFileSync(path.join(root, "series/s1/books/b1/chapters/c1/scenes/sc1.md"), "utf8"),
    ).toContain("Maeve came down the hill.");
  });

  it("saves every other kind of suggestion and refuses when suggestions are off", () => {
    const root = project();
    expect(textOf(call(root, false, "propose_note", { body: "Why?" }))).toContain("turned off");
    call(root, true, "propose_new_scene", {
      chapter_id: "c1",
      title: "Night",
      body: "The lamp went out.",
      after_scene_id: "sc1",
    });
    call(root, true, "propose_canon_update", {
      title: "Brigid",
      body: "Keeper of the flame and the well.",
      entry_id: "brigid",
    });
    call(root, true, "propose_note", { scene_id: "sc2", quote: "hissed", body: "Oil or gas?" });
    call(root, true, "propose_plot_card", { title: "The lamp fails", goal: "Darkness" });
    call(root, true, "propose_timeline_event", { title: "First lamp", year: 812, month: 3 });
    expect(suggestions(root).map((item: { kind: string }) => item.kind)).toEqual([
      "scene-new",
      "canon",
      "note",
      "plot-card",
      "timeline-event",
    ]);
    expect(
      call(root, true, "propose_new_scene", { chapter_id: "zz", title: "x", body: "y" }).result
        .isError,
    ).toBe(true);
    expect(textOf(call(root, false, "list_suggestions"))).toContain("open: scene-new · Night");
  });

  it("speaks MCP over stdio and follows the open project", async () => {
    const root = project();
    let current: string | null = null;
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (chunk) => lines.push(...String(chunk).split("\n").filter(Boolean)));
    serveStdio({ project: () => current, write: true, input, output });
    const send = (message: unknown) => input.write(`${JSON.stringify(message)}\n`);
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18" },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_binder" } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    current = root;
    send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_binder" } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const replies = lines.map((line) => JSON.parse(line));
    expect(replies.map((reply) => reply.id)).toEqual([1, 2, 3, 4]);
    expect(replies[0].result.protocolVersion).toBe("2025-06-18");
    expect(replies[0].result.instructions).toContain("never change the manuscript");
    expect(replies[1].result.tools.length).toBe(TOOLS.length);
    expect(replies[2].result.isError).toBe(true);
    expect(replies[2].result.content[0].text).toContain("No project is open");
    expect(replies[3].result.content[0].text).toContain("Hallowed Veil");
  });

  it("follows the project Joy has open and shares nothing in Sanctuary", () => {
    const root = project();
    const pointer = path.join(mkdtempSync(path.join(tmpdir(), "joy-pointer-")), "current.json");
    expect(projectFromPointer(pointer)).toBeNull();
    writeFileSync(pointer, JSON.stringify({ path: root, sealed: false }));
    expect(projectFromPointer(pointer)).toBe(root);
    writeFileSync(pointer, JSON.stringify({ path: null, sealed: true }));
    expect(projectFromPointer(pointer)).toBeNull();
    const reply = respond(() => projectFromPointer(pointer), true, {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "get_binder" },
    }) as { result: { content: { text: string }[] } };
    expect(reply.result.content[0].text).toContain("Never use AI");
  });

  it("reads Windows line endings and a byte order mark", () => {
    const root = mkdtempSync(path.join(tmpdir(), "joy-front-"));
    const file = path.join(root, "a.md");
    writeFileSync(
      file,
      "\uFEFF---\r\nid: a\r\nkind: scene\r\ntitle: 'It''s here'\r\n---\r\nBody\r\n",
    );
    const doc = readFront(file);
    expect(doc?.front).toMatchObject({ id: "a", kind: "scene", title: "It's here" });
    expect(doc?.body).toBe("Body");
  });

  it("never shares a chapter sealed in Sanctuary, or a project in Sanctuary", () => {
    const root = project();
    const manifest = path.join(root, "joy.project.json");
    writeFileSync(
      manifest,
      JSON.stringify({ name: "Hallowed Veil", ai: { sealedChapters: ["c1"] } }),
    );
    const sealed = "Set to Never use AI";
    expect(textOf(call(root, true, "get_chapter", { id: "c1" }))).toContain(sealed);
    expect(textOf(call(root, true, "get_chapter", { id: "c1" }))).not.toContain("Maeve");
    expect(textOf(call(root, true, "get_scene", { id: "sc1" }))).not.toContain("Maeve");
    expect(textOf(call(root, true, "search_manuscript", { query: "lamp" }))).toBe(
      "No scene contains that.",
    );
    expect(textOf(call(root, true, "get_binder"))).toContain("Arrival (sc1, sealed)");
    const edit = call(root, true, "propose_scene_edit", {
      scene_id: "sc1",
      title: "Sharper",
      edits: [{ find: "came down", replace: "stumbled down" }],
    });
    expect(edit.result.isError).toBe(true);

    writeFileSync(manifest, JSON.stringify({ name: "Hallowed Veil", ai: { sanctuary: true } }));
    const blocked = call(root, true, "get_binder");
    expect(blocked.result.isError).toBe(true);
    expect(textOf(blocked)).toContain("Never use AI");
  });
});
