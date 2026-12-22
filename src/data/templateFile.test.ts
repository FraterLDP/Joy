import { describe, expect, it } from "vitest";
import { newTemplates, readTemplateFile, templateSummary } from "./templateFile";

let n = 0;
const id = () => `id-${(n += 1)}`;
const read = (value: unknown) => readTemplateFile(JSON.stringify(value), id);

describe("template files", () => {
  it("reads what it knows and drops the rest", () => {
    const file = read({
      joyTemplates: 1,
      secret: "x",
      beatSheets: [
        { id: "../../x", name: " Heist ", beats: [{ name: "Crew", detail: "Five" }, {}, 3] },
        { name: "Empty", beats: [] },
        "junk",
      ],
      entryTypes: [
        {
          name: "Ship",
          slug: "../up",
          fields: [{ key: "Flag", label: "Flag" }, { label: "Flag" }],
        },
      ],
      look: { design: { bodySize: "huge" }, bodyFont: "wingdings" },
    });
    expect(file.beatSheets).toHaveLength(1);
    expect(file.beatSheets[0]).toMatchObject({
      name: "Heist",
      beats: [{ name: "Crew", detail: "Five" }],
    });
    expect(file.beatSheets[0]?.id).toMatch(/^id-/);
    expect(file.entryTypes[0]).toMatchObject({ slug: "ship", fields: [{ key: "flag" }] });
    expect(file.entryTypes[0]?.fields).toHaveLength(1);
    expect(file.look?.bodyFont).toBe("");
    expect(templateSummary(file)).toBe("1 beat sheet, 1 World entry type, and a page design");
  });

  it("refuses other files", () => {
    for (const text of ["", "[]", "null", `{"joyTemplates":2}`, "PK"]) {
      expect(() => readTemplateFile(text, id)).toThrow("not a Joy template file");
    }
  });

  it("adds each template once, and never takes a built-in type's place", () => {
    const sheet = { name: "Heist", beats: [{ name: "Crew", detail: "" }] };
    const file = read({
      joyTemplates: 1,
      beatSheets: [sheet, sheet, { ...sheet, name: "Con" }],
      entryTypes: [{ name: "Character" }, { name: "Source" }, { name: "Ship" }, { name: "Ship" }],
    });
    const fresh = newTemplates(file, [{ id: "a", ...sheet }], []);
    expect(fresh.beatSheets.map((item) => item.name)).toEqual(["Con"]);
    expect(fresh.entryTypes.map((item) => item.name)).toEqual(["Ship"]);
  });
});
