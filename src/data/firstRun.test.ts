import { describe, expect, it } from "vitest";
import { aiForFirstRun } from "./firstRun";

describe("first-run Vault or Connected", () => {
  it("turns the stored choice into the project's privacy mode", () => {
    expect(aiForFirstRun("vault")?.privacy).toBe("vault");
    expect(aiForFirstRun("connected")?.privacy).toBe("connected");
    expect(aiForFirstRun("off")).toBeNull();
    expect(aiForFirstRun("skip")).toBeNull();
    expect(aiForFirstRun(null)).toBeNull();
  });
});
