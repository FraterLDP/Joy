import { describe, expect, it } from "vitest";
import { defaultProjectAi } from "@/data/types";
import { chatTargets } from "./chatTargets";

const catalog = [{ slug: "plan-model", display_name: "Plan model" }];

describe("available chat models", () => {
  it("keeps a configured Claude route and lists ChatGPT independently", () => {
    const ai = {
      ...defaultProjectAi(),
      host: "anthropic",
      model: "claude-story",
      privacy: "connected",
    } as const;
    expect(chatTargets(ai, "account", catalog)).toMatchObject([
      { kind: "configured", label: "Claude · claude-story" },
      { kind: "chatgpt", account: "account", model: "plan-model" },
    ]);
    expect(chatTargets(ai, null, catalog)).toHaveLength(1);
  });

  it("lists a configured Gemini model only in Connected mode", () => {
    const gemini = {
      ...defaultProjectAi(),
      host: "gemini",
      model: "gemini-2.5-flash",
      privacy: "connected",
    } as const;
    expect(chatTargets(gemini, null, catalog)).toMatchObject([
      { kind: "configured", label: "Gemini · gemini-2.5-flash" },
    ]);
    expect(chatTargets({ ...gemini, privacy: "vault" }, null, catalog)).toEqual([]);
  });

  it("keeps Vault local and removes every destination in Sanctuary", () => {
    const vault = {
      ...defaultProjectAi(),
      host: "ollama",
      model: "local",
      privacy: "vault",
    } as const;
    expect(chatTargets(vault, "account", catalog)).toMatchObject([{ kind: "configured" }]);
    expect(chatTargets({ ...vault, sanctuary: true }, "account", catalog)).toEqual([]);
    expect(chatTargets(defaultProjectAi(), "account", catalog)).toEqual([]);
  });
});
