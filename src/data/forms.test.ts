import { describe, expect, it } from "vitest";
import { BEAT_TEMPLATES } from "./plot";
import { childOf, formOf, FORMS, isStarterTitle } from "./forms";
import { FORM_TEMPLATES, templatesFor } from "./templates";
import { defaultFeatures } from "./types";

describe("kinds of project", () => {
  it("treats an older project, or one it does not know, as a novel", () => {
    expect(formOf(undefined).id).toBe("novel");
    expect(formOf("opera").id).toBe("novel");
  });

  it("names new parts the way each kind does", () => {
    expect(childOf(formOf("script"), "book", 2)).toEqual({
      kind: "chapter",
      noun: "Act",
      title: "Act 2",
    });
    expect(childOf(formOf("nonfiction"), "chapter", 1)?.title).toBe("Section 1");
    expect(childOf(formOf("novel"), "scene", 1)).toBeNull();
    for (const form of FORMS) expect(isStarterTitle(`${form.chapter} 1`, "chapter")).toBe(true);
    expect(isStarterTitle("The Harbor", "chapter")).toBe(false);
  });

  it("offers only entry types, switches and shapes that exist", () => {
    const known = [...templatesFor([]), ...FORM_TEMPLATES].map((item) => item.slug);
    const ids = [...BEAT_TEMPLATES, ...FORMS.flatMap((form) => form.beats)].map((beat) => beat.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const form of FORMS) {
      expect(known).toEqual(expect.arrayContaining(form.types));
      expect(Object.keys(defaultFeatures())).toEqual(expect.arrayContaining(form.off));
      expect(form.pitch.length).toBeGreaterThan(0);
    }
  });

  it("puts a project's own entry types first and never twice", () => {
    const slugs = templatesFor([], formOf("nonfiction").types).map((item) => item.slug);
    expect(slugs.slice(0, 2)).toEqual(["source", "idea"]);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(templatesFor([]).map((item) => item.slug)).not.toContain("source");
  });
});
