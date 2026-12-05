import { describe, expect, it } from "vitest";
import { zipStored } from "./zipStore";

describe("zipStored", () => {
  it("writes a zip that names the project file", () => {
    const bytes = zipStored([
      { name: "joy.project.json", data: new TextEncoder().encode('{"name":"Lantern"}') },
    ]);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(new TextDecoder().decode(bytes)).toContain("joy.project.json");
  });
});
