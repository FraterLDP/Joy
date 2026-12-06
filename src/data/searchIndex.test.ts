import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  deleteDocument,
  ensureSchema,
  rebuildIndex,
  searchIndex,
  serializeIndexWrite,
  upsertDocument,
  type Sql,
} from "./searchIndex";
import { libraryIndexDocument, type LibraryDoc } from "./library";
import type { IndexDump } from "./types";

function openDb(): Sql {
  const db = new DatabaseSync(":memory:");
  return {
    exec(sql) {
      db.exec(sql);
    },
    run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
    all(sql, params = []) {
      return db.prepare(sql).all(...params) as never;
    },
  };
}

const dump: IndexDump = {
  documents: [
    {
      id: "scene-1",
      kind: "scene",
      title: "Arrival",
      parentId: "chapter-1",
      path: "series/s/books/b/chapters/c/scenes/scene-1.md",
      orderIndex: 0,
      wordCount: 4,
      updatedAt: "2026-12-05T18:00:00Z",
      body: "The harbor was quiet.",
    },
  ],
  notes: [
    {
      id: "note-1",
      sceneId: "scene-1",
      quote: "harbor",
      body: "Which harbor?",
      createdAt: "2026-12-05T18:00:00Z",
    },
  ],
  snapshots: [],
};

describe("search index", () => {
  it("rebuilds from files and finds a word in the scene", async () => {
    const db = openDb();
    await rebuildIndex(db, dump);
    const hits = await searchIndex(db, "harbor");
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe("scene-1");
    expect(hits[0]?.title).toBe("Arrival");
    expect(hits[0]?.snippet.toLowerCase()).toContain("harbor");
  });

  it("updates one scene without dropping the rest of the index", async () => {
    const db = openDb();
    await rebuildIndex(db, dump);
    await upsertDocument(db, {
      ...dump.documents[0]!,
      body: "The market was loud.",
      wordCount: 4,
    });
    expect(await searchIndex(db, "harbor")).toHaveLength(0);
    expect(await searchIndex(db, "market")).toHaveLength(1);
  });

  it("keeps one current search entry when two writes overlap for a scene", async () => {
    const db = openDb();
    const original = dump.documents[0]!;
    await ensureSchema(db);
    await upsertDocument(db, original);
    await Promise.all([
      upsertDocument(db, { ...original, body: "The market was loud." }, false),
      upsertDocument(db, { ...original, body: "The orchard was quiet." }, false),
    ]);
    expect(await searchIndex(db, "harbor")).toHaveLength(0);
    expect(await searchIndex(db, "market")).toHaveLength(0);
    expect(await searchIndex(db, "orchard")).toHaveLength(1);
    expect(db.all("SELECT id FROM documents_fts")).toHaveLength(1);
  });

  it("lets a scene save finish after an overlapping rebuild", async () => {
    const db = openDb();
    const original = dump.documents[0]!;
    await rebuildIndex(db, dump);
    const rebuild = serializeIndexWrite("project-index", () => rebuildIndex(db, dump));
    const save = serializeIndexWrite("project-index", () =>
      upsertDocument(db, { ...original, body: "The orchard was quiet." }),
    );

    await Promise.all([rebuild, save]);
    expect(await searchIndex(db, "harbor")).toHaveLength(0);
    expect(await searchIndex(db, "orchard")).toHaveLength(1);
  });

  it("does not pass raw search syntax through", async () => {
    const db = openDb();
    await rebuildIndex(db, dump);
    expect(await searchIndex(db, "harbor OR secret")).toEqual([]);
    expect(await searchIndex(db, "   ")).toEqual([]);
  });

  it("indexes library documents and labels their search hits as Library", async () => {
    const db = openDb();
    await rebuildIndex(db, dump);
    const guide: LibraryDoc = {
      id: "lib-tide-rules",
      slug: "tide-magic-guide",
      title: "Tide Magic Guide",
      tags: ["worldbuilding", "lanterns"],
      sourceFileName: "tide-magic.md",
      added: "2026-12-06T12:00:00Z",
      updated: "2026-12-06T12:00:00Z",
      useInChat: true,
      body: "Salt-glass lanterns bind low tide currents until moonrise.",
    };
    await upsertDocument(db, libraryIndexDocument(guide));
    const hits = await searchIndex(db, "moonrise");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      id: "lib-tide-rules",
      kind: "library",
      title: "Tide Magic Guide",
      label: "Library",
    });
    expect(hits[0]?.snippet.toLowerCase()).toContain("moonrise");

    await deleteDocument(db, guide.id);
    expect(await searchIndex(db, "moonrise")).toEqual([]);
  });
});
