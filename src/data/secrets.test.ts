import { describe, expect, it } from "vitest";
import { readerView, type GatedEntry } from "./secrets";

const entry: GatedEntry = {
  id: "ada",
  title: "Ada Voss",
  secret: false,
  spoilerLevel: 1,
  body: "She arrives with the tide.",
  fields: [
    { key: "role", label: "Role", value: "Healer", secret: false, spoilerLevel: 0 },
    { key: "fear", label: "Fear", value: "Deep water", secret: true, spoilerLevel: 0 },
    { key: "ending", label: "Ending", value: "She stays", secret: false, spoilerLevel: 3 },
  ],
};

describe("readerView", () => {
  it("hides a secret entry and fields above the ceiling", () => {
    expect(readerView({ ...entry, secret: true }, 3)).toBeNull();
    expect(readerView(entry, 0)).toBeNull();
    const shown = readerView(entry, 1);
    expect(shown?.fields.map((field) => field.key)).toEqual(["role"]);
    expect(shown?.body).toContain("tide");
  });
});
