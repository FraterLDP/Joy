import { describe, expect, it } from "vitest";
import { defaultProjectAi } from "@/data/types";
import { chatTargets } from "./chatTargets";

describe("first-run Vault or Connected", () => {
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
