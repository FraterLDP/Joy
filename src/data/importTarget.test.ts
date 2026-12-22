import { describe, expect, it } from "vitest";
import { addImportedChapters, bookChoices, bookTitleFromFile, defaultBookId } from "./importTarget";
import type { NodeMeta } from "./types";

const node = (id: string, kind: string, title: string, parentId: string | null): NodeMeta => ({
  id,
  kind,
  title,
  parentId,
  order: 0,
  wordCount: 0,
  path: "",
});

const nodes = [
  node("veil", "series", "The Hallowed Veil", null),
  node("inquest", "book", "Inquest", "veil"),
  node("nemeton", "book", "Nemeton", "veil"),
  node("ch1", "chapter", "Chapter One", "nemeton"),
  node("sc1", "scene", "Rain on the oak", "ch1"),
];

describe("import target", () => {
  it("defaults to the book that holds the open scene", () => {
    expect(defaultBookId(nodes, "sc1")).toBe("nemeton");
    expect(defaultBookId(nodes, "ch1")).toBe("nemeton");
  });

  it("falls back to the first book, or none", () => {
    expect(defaultBookId(nodes, null)).toBe("inquest");
    expect(defaultBookId(nodes, "missing")).toBe("inquest");
    expect(defaultBookId([node("s", "series", "S", null)], null)).toBeNull();
  });

  it("lists every book, naming the series only when there is more than one", () => {
    expect(bookChoices(nodes)).toEqual([
      { id: "inquest", label: "Inquest" },
      { id: "nemeton", label: "Nemeton" },
    ]);
    const two = [
      ...nodes,
      node("shores", "series", "Shores", null),
      node("d", "book", "Despair", "shores"),
    ];
    expect(bookChoices(two).map((choice) => choice.label)).toEqual([
      "Inquest · The Hallowed Veil",
      "Nemeton · The Hallowed Veil",
      "Despair · Shores",
    ]);
  });

  it("names a new book from the file", () => {
    expect(bookTitleFromFile("Nemeton.docx")).toBe("Nemeton");
    expect(bookTitleFromFile("Nemeton  draft_2.docx")).toBe("Nemeton draft 2");
    expect(bookTitleFromFile("the-hallowed-veil.md")).toBe("the hallowed veil");
    expect(bookTitleFromFile("Forty-Seven Bells.txt")).toBe("Forty-Seven Bells");
    expect(bookTitleFromFile(".docx")).toBe("Imported book");
  });
});

describe("addImportedChapters", () => {
  it("adds chapters to the chosen book, not the first one", async () => {
    const { memoryApi } = await import("@/persistence/memory");
    const opened = await memoryApi.createProject("/memory", `Pick ${crypto.randomUUID()}`);
    const series = opened.nodes.find((item) => item.kind === "series");
    const second = await memoryApi.createNode(opened.path, series?.id ?? null, "book", "Nemeton");
    const created = await addImportedChapters(
      memoryApi,
      opened.path,
      { kind: "book", bookId: second.id },
      [{ title: "Chapter One", body: "The rain fell on Carn Dubh." }],
    );
    const chapter = created.find((item) => item.kind === "chapter");
    expect(chapter?.parentId).toBe(second.id);
    const scene = created.find((item) => item.kind === "scene");
    expect(scene?.wordCount).toBe(6);
    expect((await memoryApi.readScene(opened.path, scene?.id ?? "")).body).toBe(
      "The rain fell on Carn Dubh.",
    );
  });

  it("makes a new book under the chosen series, named from the file", async () => {
    const { memoryApi } = await import("@/persistence/memory");
    const opened = await memoryApi.createProject("/memory", `New ${crypto.randomUUID()}`);
    const series = opened.nodes.find((item) => item.kind === "series");
    const created = await addImportedChapters(
      memoryApi,
      opened.path,
      { kind: "new", seriesId: series?.id ?? null, title: bookTitleFromFile("Nemeton.docx") },
      [
        { title: "Prologue", body: "Before." },
        { title: "Chapter One", body: "After." },
      ],
    );
    const book = created[0];
    expect(book).toMatchObject({ kind: "book", title: "Nemeton", parentId: series?.id });
    expect(created.filter((item) => item.kind === "chapter").map((item) => item.parentId)).toEqual([
      book?.id,
      book?.id,
    ]);
  });

  it("makes a series first when the project has none", async () => {
    const created: { kind: string; parentId: string | null; title: string }[] = [];
    const api = {
      async createNode(_path: string, parentId: string | null, kind: string, title: string) {
        const made = {
          id: `${kind}-${created.length}`,
          kind,
          title,
          parentId,
          order: 0,
          wordCount: 0,
          path: "",
        };
        created.push(made);
        return made;
      },
      async writeScene() {
        return null;
      },
    };
    await addImportedChapters(
      api,
      "/p",
      { kind: "new", seriesId: null, title: "Inquest", seriesTitle: "Veil" },
      [{ title: "One", body: "x" }],
    );
    expect(created.map((item) => `${item.kind}:${item.title}`)).toEqual([
      "series:Veil",
      "book:Inquest",
      "chapter:One",
      "scene:One",
    ]);
    expect(created[1]?.parentId).toBe("series-0");
  });
});
