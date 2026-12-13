import { describe, expect, it } from "vitest";
import { defaultProjectAi } from "./types";
import { aiForFirstRun } from "./firstRun";
import { chatTargets } from "@/pioneer/ai/chatTargets";

describe("first-run Vault or Connected", () => {
  it("turns the stored choice into the project's privacy mode", () => {
    expect(aiForFirstRun("vault")?.privacy).toBe("vault");
    expect(aiForFirstRun("connected")?.privacy).toBe("connected");
    expect(aiForFirstRun("off")).toBeNull();
    expect(aiForFirstRun("skip")).toBeNull();
    expect(aiForFirstRun(null)).toBeNull();
  });

  it("keeps Vault on a local model and Connected off a local model", () => {
    const local = {
      ...defaultProjectAi(),
      privacy: "vault" as const,
      host: "ollama" as const,
      model: "story",
    };
    const remote = {
      ...defaultProjectAi(),
      privacy: "connected" as const,
      host: "ollama" as const,
      model: "story",
    };
    expect(chatTargets(local, null, []).map((target) => target.kind)).toEqual(["configured"]);
    expect(chatTargets(remote, null, [])).toEqual([]);
    expect(
      chatTargets(
        { ...defaultProjectAi(), privacy: "vault", host: "openai", model: "gpt" },
        null,
        [],
      ),
    ).toEqual([]);
  });
});
