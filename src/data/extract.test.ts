import { describe, expect, it } from "vitest";
import { extractCandidates } from "./extract";

describe("extractCandidates", () => {
  it("counts repeated names, hears dialogue, and matches an alias", () => {
    const text =
      "Ada Voss crossed the harbor. Ada Voss waited. Ada said nothing. Ada said it again. Bo was there once.";
    const found = extractCandidates(text, [{ id: "ada", name: "Ada Voss", aliases: ["Ada"] }]);
    const ada = found.find((candidate) => candidate.name === "Ada");
    const full = found.find((candidate) => candidate.name === "Ada Voss");
    expect(ada?.kind).toBe("alias");
    expect(ada?.existingId).toBe("ada");
    expect(full?.count).toBeGreaterThanOrEqual(2);
    expect(found.some((candidate) => candidate.name === "Bo")).toBe(false);
  });
});
