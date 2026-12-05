import { describe, expect, it } from "vitest";
import { fieldsFor, slugify, templatesFor } from "./templates";

describe("templates", () => {
  it("gives a character different fields from a place", () => {
    const character = fieldsFor("character", []).map((field) => field.key);
    const place = fieldsFor("place", []).map((field) => field.key);
    expect(character).toContain("desire");
    expect(place).toContain("climate");
    expect(character).not.toEqual(place);
  });

  it("keeps a custom template when its slug is free", () => {
    const custom = [
      { id: "ship", name: "Ship", slug: slugify("Ship"), fields: [{ key: "flag", label: "Flag" }] },
    ];
    expect(templatesFor(custom).some((template) => template.slug === "ship")).toBe(true);
    expect(fieldsFor("ship", custom)[0]?.key).toBe("flag");
  });
});
