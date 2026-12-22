import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiPacket } from "@/data/aiPolicy";
import { IDEA_MARKER } from "@/data/slate";
import { defaultProjectAi, type ProjectAi } from "@/data/types";

const sent: AiPacket[] = [];
let answers: string[] = [];
const cuts: ("length" | undefined)[] = [];

vi.mock("@joy/ai", async () => {
  const policy = await import("@/data/aiPolicy");
  return {
    prepareAsk: (input: Omit<import("@/data/aiPolicy").AskInput, "edition">) =>
      policy.prepareAsk({ ...input, edition: "pioneer" }),
    currentKey: () => "test-key",
    rememberKey: async () => "test-key",
    sendPacket: async (packet: AiPacket, options: { signal?: AbortSignal }) => {
      if (options.signal?.aborted) throw new Error("aborted");
      sent.push(packet);
      return { text: answers.shift() ?? '{"ideas":[]}', cut: cuts.shift() };
    },
  };
});

const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
});

const { projectApi } = await import("@/persistence/api");
const { useProject } = await import("./project");
const { useWorld } = await import("./world");
const { useSlate } = await import("./slate");

let count = 0;

async function setup(ai: Partial<ProjectAi> = {}) {
  const api = await projectApi();
  count += 1;
  const opened = await api.createProject("/", `Blank slate test ${count}`);
  opened.manifest.ai = {
    ...defaultProjectAi(),
    privacy: "vault",
    host: "ollama",
    model: "m",
    preview: true,
    ...ai,
  };
  useProject.setState({ opened });
  await useSlate.getState().load(opened.path);
  const book = opened.nodes.find((node) => node.kind === "book")!;
  const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
  return { api, path: opened.path, book, chapter, nodes: opened.nodes };
}

async function write(body: string) {
  const made = useSlate.getState().start()!;
  useSlate.getState().edit(made.id, body);
  await useSlate.getState().flush();
  return made.id;
}

beforeEach(() => {
  sent.length = 0;
  answers = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Blank Slate sessions", () => {
  it("keeps every session with text, and never writes an empty one", async () => {
    const { api, path } = await setup();
    useSlate.getState().start();
    await useSlate.getState().flush();
    expect(await api.listSlateSessions(path)).toEqual([]);

    const id = await write(`A drifter rides in.\n\n${IDEA_MARKER}\n\nThe well is dry.`);
    useSlate.getState().star(id, "The well is dry.");
    await useSlate.getState().flush();
    const saved = await api.listSlateSessions(path);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id, words: 8 });
    expect(saved[0]?.stars.map((star) => star.quote)).toEqual(["The well is dry."]);

    await useSlate.getState().load(path);
    expect(useSlate.getState().sessions.map((item) => item.id)).toEqual([id]);
  });

  it("deletes a session only when asked", async () => {
    const { api, path } = await setup();
    const id = await write("Throwaway.");
    await useSlate.getState().removeSession(id);
    expect(await api.listSlateSessions(path)).toEqual([]);
    expect(useSlate.getState().sessions).toEqual([]);
  });
});

describe("the idea bank", () => {
  it("banks, edits and drops ideas by hand, with no AI", async () => {
    const { api, path } = await setup({ privacy: "off" });
    const id = await write("The marshal and the thief.");
    const idea = (await useSlate
      .getState()
      .bankIdea({ body: "The marshal and the thief.", sessionId: id }))!;
    expect(idea.title).toBe("The marshal and the thief");
    // The same piece from the same session is banked once.
    expect(
      await useSlate.getState().bankIdea({ body: "The marshal and the thief.", sessionId: id }),
    ).toBeNull();
    await useSlate.getState().saveIdea({ ...idea, kind: "plot", title: "Chase" });
    expect((await api.loadIdeaBank(path)).ideas).toMatchObject([
      { id: idea.id, kind: "plot", title: "Chase" },
    ]);
    await useSlate.getState().dropIdea(idea.id);
    expect((await api.loadIdeaBank(path)).ideas).toEqual([]);
  });
});

describe("sending an idea to a book", () => {
  it("adds a draft scene in a new chapter and leaves the session alone", async () => {
    const { api, path, book } = await setup();
    const sessionId = await write("Hank rides for the grade.");
    const before = (await api.listSlateSessions(path))[0];
    const idea = (await useSlate
      .getState()
      .bankIdea({ title: "The grade", body: "Hank rides for the grade.", sessionId }))!;

    const placed = await useSlate
      .getState()
      .sendIdea(idea.id, { target: "scene", bookId: book.id, chapterId: null });
    expect(placed?.target).toBe("scene");
    const nodes = useProject.getState().opened!.nodes;
    const chapter = nodes.find(
      (node) => node.kind === "chapter" && node.title === "From Blank Slate",
    );
    expect(chapter?.parentId).toBe(book.id);
    const scene = nodes.find((node) => node.id === placed?.targetId);
    expect(scene).toMatchObject({ kind: "scene", parentId: chapter?.id, title: "The grade" });
    expect((await api.readScene(path, scene!.id)).body).toContain("Hank rides for the grade.");

    expect((await api.listSlateSessions(path))[0]).toEqual(before);
    const stored = (await api.loadIdeaBank(path)).ideas[0];
    expect(stored?.placed).toHaveLength(1);
    expect(useSlate.getState().note).toMatch(/session is unchanged/);
  });

  it("adds a scene to a chapter that is already there", async () => {
    const { book, chapter } = await setup();
    const idea = (await useSlate.getState().bankIdea({ body: "A short scene." }))!;
    const placed = await useSlate
      .getState()
      .sendIdea(idea.id, { target: "scene", bookId: book.id, chapterId: chapter.id });
    const scene = useProject.getState().opened!.nodes.find((node) => node.id === placed?.targetId);
    expect(scene?.parentId).toBe(chapter.id);
  });

  it("adds a plot card to the board", async () => {
    const { api, path, chapter } = await setup();
    const idea = (await useSlate
      .getState()
      .bankIdea({ title: "Ambush", body: "Pinkertons in the express car." }))!;
    const placed = await useSlate
      .getState()
      .sendIdea(idea.id, { target: "plot", plotlineId: null, chapterId: chapter.id });
    const board = await api.loadBoard(path);
    expect(board.cards.find((card) => card.id === placed?.targetId)).toMatchObject({
      title: "Ambush",
      goal: "Pinkertons in the express car.",
      chapterId: chapter.id,
    });
  });

  it("adds a canon card", async () => {
    const { api, path } = await setup();
    useWorld.setState({ path: null });
    const idea = (await useSlate
      .getState()
      .bankIdea({ kind: "character", title: "Saul", body: "Older brother." }))!;
    const placed = await useSlate
      .getState()
      .sendIdea(idea.id, { target: "canon", entryType: "character" });
    const world = await api.loadWorld(path);
    expect(world.entries.find((entry) => entry.id === placed?.targetId)).toMatchObject({
      entryType: "character",
      title: "Saul",
      body: "Older brother.",
    });
  });

  it("says so when the book is gone and marks nothing", async () => {
    const { api, path } = await setup();
    const idea = (await useSlate.getState().bankIdea({ body: "Lost." }))!;
    expect(
      await useSlate
        .getState()
        .sendIdea(idea.id, { target: "scene", bookId: "missing", chapterId: null }),
    ).toBeNull();
    expect(useSlate.getState().error).toMatch(/no longer/);
    expect((await api.loadIdeaBank(path)).ideas[0]?.placed).toEqual([]);
  });
});

describe("Pull it apart", () => {
  it("is blocked by Sanctuary and by AI off, and sends nothing", async () => {
    await setup({ sanctuary: true });
    const id = await write("Something private.");
    await useSlate.getState().planPull(id);
    expect(useSlate.getState().plan).toBeNull();
    expect(useSlate.getState().pull.message).toMatch(/Never use AI/);

    await setup({ privacy: "off" });
    const other = await write("Something else.");
    await useSlate.getState().planPull(other);
    expect(useSlate.getState().plan).toBeNull();
    expect(useSlate.getState().pull.message).toMatch(/AI is off/);
    expect(sent).toHaveLength(0);
  });

  it("stops at the preview, then banks what comes back without changing the session", async () => {
    const { api, path } = await setup();
    const body = `A drifter rides in.\n\n${IDEA_MARKER}\n\nThe well is dry.`;
    const id = await write(body);
    await useSlate.getState().planPull(id);
    expect(useSlate.getState().plan?.parts).toHaveLength(1);
    expect(sent).toHaveLength(0);

    answers = [
      '{"ideas":[{"kind":"character","title":"Drifter","text":"A drifter rides in."},{"kind":"place","text":"The well is dry."}]}',
    ];
    await useSlate.getState().runPull();
    expect(sent).toHaveLength(1);
    expect(useSlate.getState().pull.phase).toBe("done");
    const bank = await api.loadIdeaBank(path);
    expect(bank.ideas.map((idea) => [idea.kind, idea.source, idea.sessionId])).toEqual([
      ["character", "ai", id],
      ["place", "ai", id],
    ]);
    expect((await api.listSlateSessions(path))[0]?.body).toBe(body);
  });

  it("stops if the session changes after the preview", async () => {
    await setup();
    const id = await write("First draft.");
    await useSlate.getState().planPull(id);
    useSlate.getState().edit(id, "First draft, changed.");
    await useSlate.getState().runPull();
    expect(sent).toHaveLength(0);
    expect(useSlate.getState().pull.phase).toBe("stopped");
  });
});
