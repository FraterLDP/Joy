import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiPacket } from "@/data/aiPolicy";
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
      return { text: answers.shift() ?? '{"entries":[]}', cut: cuts.shift() };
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
const { useCanonFill } = await import("./canonFill");

let count = 0;

async function setup(ai: Partial<ProjectAi> = {}) {
  const api = await projectApi();
  count += 1;
  const opened = await api.createProject("/", `Fill test ${count}`);
  const chapter = opened.nodes.find((node) => node.kind === "chapter")!;
  const scene = opened.nodes.find((node) => node.kind === "scene")!;
  const book = opened.nodes.find((node) => node.kind === "book")!;
  const text = "Caelen walked to Tara. Caelen sang. Pythia said nothing. Pythia watched.";
  await api.writeScene(opened.path, scene.id, text, 12, null, [], scene);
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
  await useWorld.getState().load(opened.path);
  useCanonFill.getState().reset(opened.path);
  return { path: opened.path, chapter };
}

beforeEach(() => {
  sent.length = 0;
  answers = [];
  onSend = null;
});

describe("canon fill desk", () => {
  it("scans existing chapters without AI, and Reject and Restore round-trip", async () => {
    const { path } = await setup();
    await useCanonFill.getState().scanNames(null);
    const names = useCanonFill.getState().proposals.map((item) => item.name);
    expect(names).toContain("Caelen");
    expect(names).toContain("Pythia");
    expect(sent).toHaveLength(0);

    const pythia = useCanonFill.getState().proposals.find((item) => item.name === "Pythia")!;
    await useCanonFill.getState().reject(pythia);
    expect((await (await projectApi()).loadContinuity(path)).dismissed).toEqual(["pythia"]);

    await useCanonFill.getState().scanNames(null);
    expect(useCanonFill.getState().proposals.map((item) => item.name)).not.toContain("Pythia");

    await useCanonFill.getState().restore(["Pythia"]);
    expect((await (await projectApi()).loadContinuity(path)).dismissed).toEqual([]);
    await useCanonFill.getState().scanNames(null);
    expect(useCanonFill.getState().proposals.map((item) => item.name)).toContain("Pythia");
  });

  it("stops at the preview, sends each chapter after Send, and writes nothing until Accept", async () => {
    await setup();
    answers = [
      '{"entries":[{"name":"Caelen","type":"character","summary":"A bard.","fields":{"role":"Bard"}},{"name":"Tara","type":"place"}]}',
      '{"entries":[{"name":"Lugh","type":"character"},{"name":"Caelen","type":"character","fields":{"fear":"Silence"}}]}',
    ];
    await useCanonFill.getState().planAi(null);
    expect(useCanonFill.getState().plan?.chunks).toHaveLength(2);
    expect(sent).toHaveLength(0);

    await useCanonFill.getState().runAi();
    expect(sent).toHaveLength(2);
    expect(sent[0]?.sentText).toContain("Caelen walked to Tara.");
    expect(sent[0]?.json).toBe(true);
    const state = useCanonFill.getState();
    expect(state.phase).toBe("done");
    expect(state.proposals.map((item) => item.name).sort()).toEqual(["Caelen", "Lugh", "Tara"]);
    const caelen = state.proposals.find((item) => item.name === "Caelen")!;
    expect(caelen.sources).toEqual(["Chapter 1", "Chapter 2"]);
    expect(caelen.fields.find((field) => field.key === "fear")?.value).toBe("Silence");
    expect(useWorld.getState().bundle.entries).toHaveLength(0);

    await useCanonFill.getState().accept(caelen);
    const saved = useWorld.getState().bundle.entries;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ title: "Caelen", entryType: "character", body: "A bard." });

    await useCanonFill.getState().acceptType("character");
    expect(
      useWorld
        .getState()
        .bundle.entries.map((entry) => entry.title)
        .sort(),
    ).toEqual(["Caelen", "Lugh"]);
    expect(useCanonFill.getState().proposals.map((item) => item.name)).toEqual(["Tara"]);
  });

  it("matches a later run to entries already accepted instead of making duplicates", async () => {
    await setup({ preview: false });
    answers = ['{"entries":[{"name":"Caelen","type":"character","fields":{"role":"Bard"}}]}'];
    await useCanonFill.getState().planAi(null);
    const first = useCanonFill.getState().proposals[0]!;
    await useCanonFill.getState().accept(first);
    answers = [
      '{"entries":[{"name":"caelen","type":"character","fields":{"fear":"Silence","role":"Thief"}}]}',
    ];
    await useCanonFill.getState().planAi(null);
    const again = useCanonFill.getState().proposals[0]!;
    expect(again.existingId).toBe(useWorld.getState().bundle.entries[0]?.id);
    await useCanonFill.getState().accept(again);
    const entries = useWorld.getState().bundle.entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.fields.find((field) => field.key === "role")?.value).toBe("Bard");
    expect(entries[0]?.fields.find((field) => field.key === "fear")?.value).toBe("Silence");
  });

  it("sends nothing under Sanctuary or with AI off", async () => {
    await setup({ sanctuary: true });
    await useCanonFill.getState().planAi(null);
    expect(useCanonFill.getState().plan).toBeNull();
    expect(useCanonFill.getState().message).toMatch(/Never use AI/);
    await setup({ privacy: "off" });
    await useCanonFill.getState().planAi(null);
    expect(useCanonFill.getState().message).toMatch(/off/);
    expect(sent).toHaveLength(0);
  });

  it("leaves out chapters the model is not allowed to see", async () => {
    const { chapter } = await setup({ preview: true });
    useProject.setState((state) => ({
      opened: state.opened && {
        ...state.opened,
        manifest: {
          ...state.opened.manifest,
          ai: {
            ...state.opened.manifest.ai!,
            context: { bookIds: null, chapterIds: [chapter.id], entryIds: null },
          },
        },
      },
    }));
    await useCanonFill.getState().planAi(null);
    const plan = useCanonFill.getState().plan!;
    expect(plan.chunks.map((chunk) => chunk.chapterId)).toEqual([chapter.id]);
    expect(plan.hidden).toBe(1);
  });

  it("Stop ends the run and keeps the cards found so far", async () => {
    await setup();
    answers = ['{"entries":[{"name":"Caelen"}]}'];
    await useCanonFill.getState().planAi(null);
    // Press Stop while the first part is out.
    onSend = () => useCanonFill.getState().stop();
    await useCanonFill.getState().runAi();
    const state = useCanonFill.getState();
    expect(state.phase).toBe("stopped");
    expect(sent).toHaveLength(1);
    expect(state.proposals.map((item) => item.name)).toEqual(["Caelen"]);
    expect(state.message).toMatch(/Stopped after 1 of 2/);
  });

  it("keeps unaccepted name cards in the project folder", async () => {
    const { path } = await setup();
    await useCanonFill.getState().scanNames(null);
    const names = useCanonFill
      .getState()
      .proposals.map((item) => item.name)
      .sort();
    expect(names).toEqual(["Caelen", "Pythia"]);
    useCanonFill.getState().reset(null);
    expect(useCanonFill.getState().proposals).toEqual([]);
    await useCanonFill.getState().load(path);
    expect(
      useCanonFill
        .getState()
        .proposals.map((item) => item.name)
        .sort(),
    ).toEqual(names);
  });
});

it("stops before sending a queued chapter when access is narrowed mid-run", async () => {
  const { chapter } = await setup();
  await useCanonFill.getState().planAi(null);
  onSend = () => {
    const opened = useProject.getState().opened!;
    const ai = opened.manifest.ai!;
    useProject.setState({
      opened: {
        ...opened,
        manifest: {
          ...opened.manifest,
          ai: { ...ai, context: { ...ai.context, chapterIds: [chapter.id] } },
        },
      },
    });
  };
  await useCanonFill.getState().runAi();
  expect(sent.map((packet) => packet.citations[0]?.id)).toEqual([chapter.id]);
});
