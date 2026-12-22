import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultProjectAi, type ProjectAi } from "@/data/types";
import { projectApi } from "@/persistence/api";
import { useProject } from "@/state/project";
import { contextScenes } from "./chatContext";
import { readSummary } from "./chatStorage";
import type { ChatTarget } from "./chatTargets";
import { summaryStatus, useSummaries } from "./summaries";

type Answer = { content?: string; reason?: string; before?: () => void; status?: number };
let answers: Answer[] = [];
const sent: string[] = [];
vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
  if (!String(url).endsWith("/api/chat")) return new Response("{}", { status: 404 });
  init?.signal?.throwIfAborted();
  sent.push(String(init?.body));
  const answer = answers.shift() ?? { content: "It happened." };
  answer.before?.();
  init?.signal?.throwIfAborted();
  return Response.json(
    {
      message: { content: answer.content ?? "" },
      done: true,
      done_reason: answer.reason ?? "stop",
    },
    { status: answer.status ?? 200 },
  );
});

const target: ChatTarget = { kind: "configured", key: "configured", label: "Ollama · m" };
let count = 0;

async function setup(ai: Partial<ProjectAi> = {}, repeat = 100) {
  const api = await projectApi();
  const made = await api.createProject("/", `Summaries ${++count}`);
  const book = made.nodes.find((node) => node.kind === "book")!;
  const chapters: string[] = [];
  for (const title of ["Harbor", "Lantern", "Storm"]) {
    const chapter = await api.createNode(made.path, book.id, "chapter", title);
    chapters.push(chapter.id);
    const scene = await api.createNode(made.path, chapter.id, "scene", title);
    const body = `The ${title.toLowerCase()} waited. `.repeat(repeat);
    await api.writeScene(made.path, scene.id, body, 4, null, [], scene);
  }
  const project = await api.openProject(made.path);
  project.manifest.ai = {
    ...defaultProjectAi(),
    privacy: "vault",
    host: "ollama",
    model: "m",
    ...ai,
  };
  useProject.setState({ opened: project });
  const first = project.nodes.find((node) => node.kind === "scene")!;
  const scenes = contextScenes(project.nodes, first.id, "book", project.manifest.ai);
  const status = () => summaryStatus(project, null, scenes, new AbortController().signal);
  const prepare = (all = false) =>
    useSummaries.getState().prepare({ project, live: null, scenes, target, all });
  return { project, chapters, status, prepare };
}

beforeEach(() => {
  answers = [];
  sent.length = 0;
  useSummaries.setState({ phase: "idle", plan: null, message: "", problems: [], controller: null });
});

describe("chapter summaries", () => {
  it("sends nothing before the preview is accepted, then only what is still missing", async () => {
    const { project, chapters, status, prepare } = await setup();
    await prepare();
    expect(useSummaries.getState().phase).toBe("preview");
    expect(sent).toHaveLength(0);
    answers = [{ content: "<think>hm</think>\nThe harbor waits." }];
    await useSummaries.getState().run();
    expect(sent).toHaveLength(3);
    expect(sent[0]).toContain("The harbor waited.");
    expect(sent[0]).not.toContain("The lantern waited.");
    expect((await readSummary(project.path, chapters[0]!))?.text).toBe("The harbor waits.");
    expect(await status()).toEqual({ total: 3, missing: 0, outdated: 0 });

    await prepare();
    expect(useSummaries.getState().message).toMatch(/already has a summary/);
    await prepare(true);
    expect(useSummaries.getState().plan?.chapters).toHaveLength(3);
  });

  it("does not keep half a summary, and goes on past a chapter that was declined", async () => {
    const { project, chapters, status, prepare } = await setup();
    await prepare();
    answers = [{ content: "The harbor", reason: "length" }, { reason: "content_filter" }];
    await useSummaries.getState().run();
    expect(await status()).toEqual({ total: 3, missing: 2, outdated: 0 });
    expect(await readSummary(project.path, chapters[0]!)).toBeNull();
    expect(useSummaries.getState().problems).toEqual([
      expect.stringMatching(/^Harbor: .*cut short/),
      expect.stringMatching(/^Lantern: .*declined/),
    ]);
    expect(useSummaries.getState().message).toMatch(/1 summary written. 2 chapters could not/);
  });

  it("stops when asked and keeps the summaries it has", async () => {
    const { status, prepare } = await setup();
    await prepare();
    answers = [
      { content: "One." },
      { content: "Two.", before: () => useSummaries.getState().stop() },
    ];
    await useSummaries.getState().run();
    expect(sent).toHaveLength(2);
    expect(useSummaries.getState()).toMatchObject({
      phase: "idle",
      message: "Stopped. 1 summary saved.",
    });
    expect((await status()).missing).toBe(2);
  });

  it("sends and saves nothing more once a chapter is sealed", async () => {
    const { project, chapters, prepare } = await setup();
    await prepare();
    const seal = () => {
      const ai = { ...project.manifest.ai!, sealedChapters: [chapters[1]!] };
      useProject.setState({ opened: { ...project, manifest: { ...project.manifest, ai } } });
    };
    answers = [{ content: "One.", before: seal }];
    await useSummaries.getState().run();
    expect(sent).toHaveLength(1);
    expect(await readSummary(project.path, chapters[0]!)).toBeNull();
    expect(useSummaries.getState().message).toMatch(/AI settings changed/);
  });

  it("leaves sealed chapters out and is blocked by Sanctuary", async () => {
    const sealed = await setup();
    sealed.project.manifest.ai!.sealedChapters = [sealed.chapters[0]!];
    await sealed.prepare();
    expect(useSummaries.getState().plan?.chapters.map(({ title }) => title)).toEqual([
      "Lantern",
      "Storm",
    ]);
    useSummaries.getState().stop();
    const { prepare } = await setup({ sanctuary: true });
    await prepare();
    expect(useSummaries.getState()).toMatchObject({ phase: "idle", plan: null });
    expect(sent).toHaveLength(0);
  });

  it("reads a long chapter in parts and joins them", async () => {
    const { project, chapters, prepare } = await setup({}, 1200);
    await prepare();
    answers = [{ content: "First." }, { content: "Then." }];
    await useSummaries.getState().run();
    expect(sent[0]).toContain("Harbor (part 1 of 2)");
    expect((await readSummary(project.path, chapters[0]!))?.text).toBe("First.\nThen.");
  });
});
