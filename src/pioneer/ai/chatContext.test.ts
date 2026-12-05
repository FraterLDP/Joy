import { describe, expect, it } from "vitest";
import { defaultProjectAi, type NodeMeta, type OpenedProject } from "@/data/types";
import { contextPlan, contextScenes, manuscriptContext } from "./chatContext";
import { historyFor, listChats, saveChat, deleteChat, readSummary } from "./chatStorage";
import { checkModel } from "./providers";
import { projectApi } from "@/persistence/api";

const node = (id: string, kind: string, parentId: string | null): NodeMeta => ({
  id,
  kind,
  parentId,
  title: id,
  path: id,
  order: 0,
  wordCount: 0,
});
const nodes = [
  node("s", "series", null),
  node("other", "series", null),
  node("one", "book", "s"),
  node("a", "chapter", "one"),
  node("b", "chapter", "one"),
  node("ad", "scene", "a"),
  node("ae", "scene", "a"),
  node("bf", "scene", "b"),
  node("two", "book", "s"),
  node("c", "chapter", "two"),
  node("cg", "scene", "c"),
  node("three", "book", "other"),
  node("x", "chapter", "three"),
  node("x1", "scene", "x"),
  node("orphan", "scene", "no-chapter"),
];
const ai = defaultProjectAi();

describe("chat context", () => {
  it("intersects scope with both parent allowlists and excludes orphaned scenes", () => {
    expect(contextScenes(nodes, "ad", "scene", ai).map((n) => n.id)).toEqual(["ad"]);
    expect(contextScenes(nodes, "ad", "chapter", ai).map((n) => n.id)).toEqual(["ad", "ae"]);
    expect(contextScenes(nodes, "ad", "book", ai).map((n) => n.id)).toEqual(["ad", "ae", "bf"]);
    expect(contextScenes(nodes, "ad", "series", ai).map((n) => n.id)).toEqual([
      "ad",
      "ae",
      "bf",
      "cg",
    ]);
    expect(
      contextScenes(nodes, "bf", "scene", {
        ...ai,
        context: {
          bookIds: ["one"],
          chapterIds: ["a", "c"],
          entryIds: null,
        },
      }),
    ).toEqual([]);
    expect(
      contextScenes(nodes, "ad", "series", {
        ...ai,
        context: {
          bookIds: ["one"],
          chapterIds: ["a", "c"],
          entryIds: null,
        },
      }).map((n) => n.id),
    ).toEqual(["ad", "ae"]);
  });

  it("excludes disallowed canon and drops history when the source scope or host changes", () => {
    const project = { nodes } as OpenedProject;
    const entries = ["lamp", "map"].map((id) => ({ id, title: id, entryType: "object", body: id }));
    const limited = { ...ai, context: { ...ai.context, entryIds: ["lamp"] } };
    const plan = contextPlan(project, null, "series", limited, true, entries);
    const turn = {
      question: "Where?",
      selection: "Lantern",
      answer: "By the lamp.",
      context: plan.key,
    };
    expect(contextScenes(nodes, undefined, "series", ai)).toEqual([]);
    expect(plan.entries.map(({ id }) => id)).toEqual(["lamp"]);
    expect(historyFor([turn], plan.key)).toEqual([
      { role: "user", content: "Where?\n\nSelected passage:\nLantern" },
      { role: "assistant", content: "By the lamp." },
    ]);
    const noCanon = contextPlan(project, null, "series", limited, false, entries);
    expect(noCanon.entries).toEqual([]);
    expect(historyFor([turn], noCanon.key)).toEqual([]);
    const cloud = contextPlan(
      project,
      null,
      "series",
      { ...limited, host: "openai", privacy: "connected" },
      true,
      entries,
    );
    expect(historyFor([turn], cloud.key)).toEqual([]);
  });

  it("rejects cloud hosts in Vault and local hosts in Connected", () => {
    expect(() => checkModel({ ...ai, privacy: "vault", host: "anthropic", model: "test" })).toThrow(
      /Ollama/,
    );
    expect(() =>
      checkModel({ ...ai, privacy: "connected", host: "ollama", model: "test" }),
    ).toThrow(/Anthropic/);
    expect(() =>
      checkModel({ ...ai, privacy: "vault", host: "lmstudio", model: "test" }),
    ).not.toThrow();
  });

  it("saves local summaries, refreshes changed source, and picks question-relevant chapters", async () => {
    const api = await projectApi();
    let project = await api.createProject("/projects", "Summary test");
    const first = project.nodes.find((n) => n.kind === "scene")!;
    const book = project.nodes.find((n) => n.kind === "book")!;
    for (const title of ["Water", "Fire", "Earth"]) {
      const chapter = await api.createNode(project.path, book.id, "chapter", title);
      const scene = await api.createNode(project.path, chapter.id, "scene", title);
      await api.writeScene(
        project.path,
        scene.id,
        `The ${title.toLowerCase()} was cold.`,
        4,
        null,
        [],
        scene,
      );
    }
    project = await api.openProject(project.path);
    const scenes = contextScenes(project.nodes, first.id, "book", ai);
    const signal = new AbortController().signal;
    const firstPass = await manuscriptContext(
      project,
      null,
      scenes,
      "book",
      "Where was water?",
      signal,
    );
    expect(firstPass.filter(({ title }) => title.includes("local summary"))).toHaveLength(4);
    expect(firstPass.at(-2)?.title).toBe("Water");
    expect(firstPass).toHaveLength(6);
    const before = await readSummary(project.path, first.parentId!);
    await api.writeScene(project.path, first.id, "The lantern is new.", 4, null, [], first);
    await manuscriptContext(project, null, scenes, "book", "lantern", signal);
    const after = await readSummary(project.path, first.parentId!);
    expect(after?.text).toContain("The lantern is new.");
    expect(after?.digest).not.toBe(before?.digest);
  });

  it("stores one independent record per conversation and scopes it to the project", async () => {
    const chat = { id: "one", title: "One", date: "2026-12-05", turns: [] };
    await saveChat("test-project", chat);
    await saveChat("test-project", { ...chat, id: "two", title: "Two" });
    await saveChat("test-project", { ...chat, title: "Renamed" });
    expect(await listChats("test-project")).toHaveLength(2);
    expect(await listChats("another-project")).toEqual([]);
    await deleteChat("test-project", "two");
    expect(await listChats("test-project")).toEqual([{ ...chat, title: "Renamed" }]);
  });
});
