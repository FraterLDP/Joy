import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiPacket } from "@/data/aiPolicy";
import { emptyBoard } from "@/data/plot";
import { defaultProjectAi, type ProjectAi } from "@/data/types";

const sent: AiPacket[] = [];
let answers: string[] = [];
const cuts: ("length" | undefined)[] = [];
let onSend: (() => void) | null = null;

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
      onSend?.();
      return { text: answers.shift() ?? '{"cards":[]}', cut: cuts.shift() };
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
const { usePlotFill, PLOT_FILL_PURPOSE } = await import("./plotFill");

let count = 0;
const lines = emptyBoard().plotlines;

async function setup(ai: Partial<ProjectAi> = {}) {
  const api = await projectApi();
  count += 1;
  const opened = await api.createProject("/", `Plot fill test ${count}`);
  const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
  const scene = opened.nodes.find((node) => node.kind === "scene")!;
  const book = opened.nodes.find((node) => node.kind === "book")!;
  await api.writeScene(opened.path, scene.id, "Calas stood before the court.", 5, null, [], scene);
  const second = await api.createNode(opened.path, book.id, "chapter", "Chapter 2");
  const secondScene = await api.createNode(opened.path, second.id, "scene", "Scene");
  await api.writeScene(opened.path, secondScene.id, "Lugh came home.", 3, null, [], secondScene);
  const reopened = await api.openProject(opened.path);
  reopened.manifest.ai = {
    ...defaultProjectAi(),
    privacy: "vault",
    host: "ollama",
    model: "m",
    ...ai,
  };
  useProject.setState({ opened: reopened });
  usePlotFill.getState().reset(opened.path);
  return { path: opened.path, book, chapter, second };
}

beforeEach(() => {
  sent.length = 0;
  answers = [];
  onSend = null;
});

describe("plot fill desk", () => {
  it("says when a part was cut short, so missing cards are not taken for none", async () => {
    const { book } = await setup();
    answers = ['{"cards":[{"title":"The cou'];
    cuts.push("length");
    await usePlotFill.getState().planAi(book.id, lines);
    await usePlotFill.getState().runAi();
    const { problems } = usePlotFill.getState();
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/cut short.*Some cards may be missing/);
  });

  it("stops at the preview, then sends one chapter at a time and only proposes cards", async () => {
    const { path, book, chapter, second } = await setup();
    answers = [
      '{"cards":[{"title":"The court","pov":"Calas","plotline":"Main"}]}',
      '{"cards":[{"title":"Homecoming","plotline":"Lugh"}]}',
    ];
    await usePlotFill.getState().planAi(book.id, lines);
    expect(usePlotFill.getState().plan?.chunks.map((chunk) => chunk.chapterId)).toEqual([
      chapter.id,
      second.id,
    ]);
    expect(sent).toHaveLength(0);

    await usePlotFill.getState().runAi();
    expect(sent).toHaveLength(2);
    expect(sent[0]?.purpose).toBe(PLOT_FILL_PURPOSE);
    expect(sent[0]?.sentText).toContain("Calas stood before the court.");
    expect(sent[0]?.sentText).not.toContain("Lugh came home.");
    expect(sent[0]?.prompt).toContain("Plot lines on the board: Main");
    const state = usePlotFill.getState();
    expect(state.phase).toBe("done");
    expect(state.proposals.map((item) => [item.title, item.chapterId])).toEqual([
      ["The court", chapter.id],
      ["Homecoming", second.id],
    ]);
    // Drafting writes nothing: the board file is untouched until the writer accepts.
    expect((await (await projectApi()).loadBoard(path)).cards).toHaveLength(0);
  });

  it("uses a configured Gemini model for plot drafting after review", async () => {
    const { book } = await setup({ privacy: "connected", host: "gemini", model: "gemini-story" });
    await usePlotFill.getState().planAi(book.id, lines);
    expect(usePlotFill.getState().plan).toMatchObject({ host: "gemini", model: "gemini-story" });
    expect(sent).toHaveLength(0);
    await usePlotFill.getState().runAi();
    expect(sent).toHaveLength(2);
    expect(usePlotFill.getState().phase).toBe("done");
  });

  it("sends nothing under Sanctuary, with AI off, or without a model", async () => {
    const first = await setup({ sanctuary: true });
    await usePlotFill.getState().planAi(first.book.id, lines);
    expect(usePlotFill.getState().plan).toBeNull();
    expect(usePlotFill.getState().message).toMatch(/Never use AI/);
    const second = await setup({ privacy: "off" });
    await usePlotFill.getState().planAi(second.book.id, lines);
    expect(usePlotFill.getState().message).toMatch(/AI is off/);
    const third = await setup({ model: "" });
    await usePlotFill.getState().planAi(third.book.id, lines);
    expect(usePlotFill.getState().message).toMatch(/Choose a model/);
    expect(sent).toHaveLength(0);
  });

  it("leaves out chapters and books the model is not allowed to see", async () => {
    const { book, chapter } = await setup();
    const allow = (context: { bookIds: string[] | null; chapterIds: string[] | null }) =>
      useProject.setState((state) => ({
        opened: state.opened && {
          ...state.opened,
          manifest: {
            ...state.opened.manifest,
            ai: { ...state.opened.manifest.ai!, context: { ...context, entryIds: null } },
          },
        },
      }));
    allow({ bookIds: null, chapterIds: [chapter.id] });
    await usePlotFill.getState().planAi(book.id, lines);
    const plan = usePlotFill.getState().plan!;
    expect(plan.chunks.map((chunk) => chunk.chapterId)).toEqual([chapter.id]);
    expect(plan.hidden).toBe(1);
    allow({ bookIds: [], chapterIds: null });
    await usePlotFill.getState().planAi(book.id, lines);
    expect(usePlotFill.getState().plan).toBeNull();
    expect(usePlotFill.getState().message).toMatch(/not allowed/);
  });

  it("Stop keeps the cards drafted so far, and Sanctuary mid-run stops the next send", async () => {
    const { book } = await setup();
    answers = ['{"cards":[{"title":"The court"}]}'];
    await usePlotFill.getState().planAi(book.id, lines);
    onSend = () => usePlotFill.getState().stop();
    await usePlotFill.getState().runAi();
    expect(usePlotFill.getState().phase).toBe("stopped");
    expect(sent).toHaveLength(1);
    expect(usePlotFill.getState().proposals.map((item) => item.title)).toEqual(["The court"]);

    sent.length = 0;
    await usePlotFill.getState().planAi(book.id, lines);
    onSend = () =>
      useProject.setState((state) => ({
        opened: state.opened && {
          ...state.opened,
          manifest: {
            ...state.opened.manifest,
            ai: { ...state.opened.manifest.ai!, sanctuary: true },
          },
        },
      }));
    await usePlotFill.getState().runAi();
    expect(sent).toHaveLength(1);
    expect(usePlotFill.getState().phase).toBe("stopped");
  });

  it("Reject drops a draft and Clear empties the list", async () => {
    const { book } = await setup({ preview: false });
    answers = ['{"cards":[{"title":"Arrival"},{"title":"Battle"}]}'];
    await usePlotFill.getState().planAi(book.id, lines);
    const [a] = usePlotFill.getState().proposals;
    usePlotFill.getState().remove([a!.key]);
    expect(usePlotFill.getState().proposals.map((item) => item.title)).toEqual(["Battle"]);
    usePlotFill.getState().clear();
    expect(usePlotFill.getState().proposals).toEqual([]);
  });

  it("keeps unaccepted drafts in the project folder", async () => {
    const { path, book } = await setup({ preview: false });
    answers = ['{"cards":[{"title":"Arrival"},{"title":"Battle"}]}'];
    await usePlotFill.getState().planAi(book.id, lines);
    const titles = usePlotFill
      .getState()
      .proposals.map((item) => item.title)
      .sort();
    expect(titles).toEqual(["Arrival", "Battle"]);
    usePlotFill.getState().reset(null);
    await usePlotFill.getState().load(path);
    expect(
      usePlotFill
        .getState()
        .proposals.map((item) => item.title)
        .sort(),
    ).toEqual(titles);
  });
});
