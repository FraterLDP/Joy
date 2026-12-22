import { describe, expect, it } from "vitest";
import { buildPacket } from "@/data/aiPolicy";
import type { LibraryDoc } from "@/data/library";
import { defaultProjectAi, type NodeMeta, type OpenedProject } from "@/data/types";
import {
  chapterTexts,
  chunkLibraryDoc,
  contextPlan,
  contextScenes,
  manuscriptContext,
  rankLibraryChunks,
  selectLibraryContext,
} from "./chatContext";
import { historyFor, listChats, saveChat, deleteChat, saveSummary } from "./chatStorage";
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

  it("lists chapters in story order, not by title", () => {
    const moved = nodes.map((item) =>
      item.id === "b" ? { ...item, order: 0 } : item.id === "a" ? { ...item, order: 1 } : item,
    );
    expect(contextScenes(moved, "ad", "book", ai).map((n) => n.id)).toEqual(["bf", "ad", "ae"]);
  });

  it("sends short chapters whole, long ones as a summary, and says when it has neither", async () => {
    const api = await projectApi();
    let project = await api.createProject("/projects", "Summary test");
    const first = project.nodes.find((n) => n.kind === "scene")!;
    const book = project.nodes.find((n) => n.kind === "book")!;
    const long = (word: string) => `The ${word} was cold. `.repeat(100);
    const ids: Record<string, string> = {};
    for (const [title, body] of [
      ["Water", long("water")],
      ["Fire", long("fire")],
      ["Earth", long("earth")],
      ["Short", "A short scene."],
    ] as const) {
      const chapter = await api.createNode(project.path, book.id, "chapter", title);
      ids[title] = chapter.id;
      const scene = await api.createNode(project.path, chapter.id, "scene", title);
      await api.writeScene(project.path, scene.id, body, 4, null, [], scene);
    }
    project = await api.openProject(project.path);
    const scenes = contextScenes(project.nodes, first.id, "book", ai);
    const signal = new AbortController().signal;
    const texts = await chapterTexts(project, null, scenes, signal);
    const digest = texts.find(({ id }) => id === ids.Water)!.digest;
    await saveSummary(project.path, ids.Water!, { digest, text: "Water rises.", model: "m" });
    await saveSummary(project.path, ids.Fire!, { digest: "older", text: "Fire dies.", model: "m" });
    // An extract kept by an earlier version is not a summary.
    await saveSummary(project.path, ids.Earth!, { digest: "older", text: "Old extract." });

    const sent = await manuscriptContext(project, null, scenes, "book", "water?", signal);
    expect(sent.map(({ title }) => title)).toEqual([
      "Water (summary)",
      "Fire (summary from before its latest changes)",
      "Earth (opening, middle, and end only)",
      "Short",
      "Water",
      "Fire",
    ]);
    expect(sent[0]?.body).toBe("Water rises.");
    expect(sent[2]?.body).not.toContain("Old extract.");
    expect(sent[3]?.body).toContain("A short scene.");

    const sealed = await manuscriptContext(project, null, scenes, "book", "water?", signal, [
      ids.Water!,
    ]);
    expect(JSON.stringify(sealed)).not.toMatch(/Water rises|water was cold/);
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

  it("chunks library documents into 300-500 word sections along headings and paragraphs", () => {
    const paragraph = (seed: string, words: number) =>
      Array.from({ length: words }, (_, index) => `${seed}${index}`).join(" ") + ".";
    const doc: LibraryDoc = {
      id: "doc-guide",
      slug: "harbor-guide",
      title: "Harbor Guide",
      tags: ["worldbuilding"],
      sourceFileName: "harbor-guide.md",
      added: "2026-12-06T12:00:00Z",
      updated: "2026-12-06T12:00:00Z",
      useInChat: true,
      body: [
        "# Harbor Laws",
        paragraph("law", 180),
        paragraph("custom", 190),
        "# Tide Lanterns",
        paragraph("lantern", 190),
        paragraph("glass", 180),
        "# Deep Reefs",
        paragraph("reef", 210),
        paragraph("anchor", 170),
      ].join("\n\n"),
    };
    const chunks = chunkLibraryDoc(doc);
    expect(chunks.length).toBeGreaterThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.words).toBeGreaterThanOrEqual(300);
      expect(chunk.words).toBeLessThanOrEqual(500);
      expect(chunk.docTitle).toBe("Harbor Guide");
    }
    expect(chunks[0]?.text).toContain("# Harbor Laws");
    expect(chunks[1]?.text).toContain("# Tide Lanterns");
    expect(chunks[2]?.text).toContain("# Deep Reefs");

    const singleWall: LibraryDoc = {
      ...doc,
      id: "doc-wall",
      body: paragraph("stone", 950),
    };
    const wallChunks = chunkLibraryDoc(singleWall);
    expect(wallChunks.length).toBeGreaterThanOrEqual(2);
    for (const chunk of wallChunks) {
      expect(chunk.words).toBeLessThanOrEqual(500);
    }
  });

  it("ranks library chunks by question, selection, and scene overlap within the token budget", () => {
    const filler = (word: string, count: number) => Array(count).fill(word).join(" ");
    const docs: LibraryDoc[] = [
      {
        id: "lib-magic",
        slug: "salt-magic",
        title: "Salt Magic Rules",
        tags: ["magic", "lanterns"],
        sourceFileName: "salt-magic.md",
        added: "2026-12-06T12:00:00Z",
        updated: "2026-12-06T12:00:00Z",
        useInChat: true,
        body: `Salt-glass lanterns require tidal brine and copper wicks. ${filler("brine", 260)}`,
      },
      {
        id: "lib-guild",
        slug: "harbor-guild",
        title: "Harbor Guild Charter",
        tags: ["politics"],
        sourceFileName: "guild.md",
        added: "2026-12-06T12:00:00Z",
        updated: "2026-12-06T12:00:00Z",
        useInChat: true,
        body: `Harbor bells toll twice when smugglers cross the breakwater. ${filler("bells", 260)}`,
      },
      {
        id: "lib-glacier",
        slug: "northern-glaciers",
        title: "Northern Glaciers",
        tags: ["geography"],
        sourceFileName: "glaciers.md",
        added: "2026-12-06T12:00:00Z",
        updated: "2026-12-06T12:00:00Z",
        useInChat: true,
        body: `Alpine frost covers the frozen passes all winter. ${filler("frost", 260)}`,
      },
    ];

    const ranked = rankLibraryChunks(
      docs,
      {
        question: "How do copper wicks work in lanterns?",
        selection: "She lifted the salt-glass lantern.",
        sceneText: "The harbor bells rang over the breakwater.",
      },
      { sanctuary: false, privacy: "connected" },
    );
    expect(ranked[0]?.docId).toBe("lib-magic");
    expect(ranked[1]?.docId).toBe("lib-guild");
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
    expect(ranked[1]!.score).toBeGreaterThan(ranked[2]!.score);

    const budget = ranked[0]!.tokens + 10;
    const capped = selectLibraryContext(
      docs,
      {
        question: "How do copper wicks work in lanterns?",
        selection: "She lifted the salt-glass lantern.",
        sceneText: "The harbor bells rang over the breakwater.",
      },
      { tokenBudget: budget, ai: { sanctuary: false, privacy: "connected" } },
    );
    expect(capped.tokens).toBeLessThanOrEqual(budget);
    expect(capped.chunks.map((chunk) => chunk.docId)).toEqual(["lib-magic"]);
    expect(capped.sources).toEqual([{ id: "lib-magic", title: "Salt Magic Rules" }]);

    const packet = buildPacket({
      purpose: "Writing chat",
      question: "How do copper wicks work?",
      entries: [],
      scenes: [],
      library: capped.chunks.map((chunk) => ({
        id: chunk.docId,
        title: chunk.docTitle,
        body: chunk.text,
      })),
    });
    expect(packet.sentText).toContain("Library: Salt Magic Rules (lib-magic)");
    expect(packet.citations).toContainEqual({
      id: "lib-magic",
      title: "Salt Magic Rules",
      kind: "library",
    });
  });

  it("excludes library documents in Sanctuary, Off mode, or when useInChat is off, and keys contextPlan on library ids", () => {
    const project = { nodes } as OpenedProject;
    const allowedDoc: LibraryDoc = {
      id: "lib-on",
      slug: "style-sheet",
      title: "Style Sheet",
      tags: ["style"],
      sourceFileName: "style.md",
      added: "2026-12-06T12:00:00Z",
      updated: "2026-12-06T12:00:00Z",
      useInChat: true,
      body: "Avoid modern idioms in harbor dialogue.",
    };
    const excludedDoc: LibraryDoc = {
      ...allowedDoc,
      id: "lib-off",
      slug: "private-notes",
      title: "Private Research",
      useInChat: false,
      body: "Secret plot twist about the harbor.",
    };

    const connectedAi = { ...ai, privacy: "connected" as const, host: "gemini" as const };
    const sanctuaryAi = { ...connectedAi, sanctuary: true };
    const offAi = { ...connectedAi, privacy: "off" as const };

    expect(
      selectLibraryContext([allowedDoc, excludedDoc], { question: "harbor" }, { ai: sanctuaryAi })
        .chunks,
    ).toEqual([]);
    expect(
      selectLibraryContext([allowedDoc, excludedDoc], { question: "harbor" }, { ai: offAi }).chunks,
    ).toEqual([]);
    const onlyEnabled = selectLibraryContext(
      [allowedDoc, excludedDoc],
      { question: "harbor" },
      { ai: connectedAi },
    );
    expect(onlyEnabled.sources).toEqual([{ id: "lib-on", title: "Style Sheet" }]);

    const withLibrary = contextPlan(
      project,
      null,
      "scene",
      connectedAi,
      true,
      [],
      undefined,
      true,
      [allowedDoc, excludedDoc],
    );
    const withoutLibrary = contextPlan(
      project,
      null,
      "scene",
      connectedAi,
      true,
      [],
      undefined,
      false,
      [allowedDoc, excludedDoc],
    );
    const inSanctuary = contextPlan(
      project,
      null,
      "scene",
      sanctuaryAi,
      true,
      [],
      undefined,
      true,
      [allowedDoc, excludedDoc],
    );
    expect(withLibrary.library.map((doc) => doc.id)).toEqual(["lib-on"]);
    expect(withoutLibrary.library).toEqual([]);
    expect(inSanctuary.library).toEqual([]);
    expect(withLibrary.key).not.toBe(withoutLibrary.key);
    expect(withLibrary.key).toContain("lib-on");
    expect(withLibrary.key).not.toContain("lib-off");
  });
});
