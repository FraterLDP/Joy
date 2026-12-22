import { beforeAll, describe, expect, it } from "vitest";
import { inflect, loadThesaurus, type Thesaurus } from "./thesaurus";

let book: Thesaurus;
beforeAll(async () => {
  book = await loadThesaurus();
});
const words = (word: string) => book.lookUp(word).flatMap((item) => [...item.same, ...item.near]);

describe("the thesaurus", () => {
  it("gives meanings, close words, and opposites", () => {
    expect(words("quiet")).toEqual(expect.arrayContaining(["silent", "restrained"]));
    expect(book.lookUp("quiet").flatMap((item) => item.opposite)).toContain("noisy");
    expect(words("zzyx")).toEqual([]);
  });

  it("answers in the form that was asked for", () => {
    expect(words("walked")).not.toContain("walk");
    expect(words("shouted")).toContain("yelled");
    expect(words("Shouting")).toContain("Yelling");
    expect(words("began")).toContain("started");
    expect(words("houses").length).toBeGreaterThan(0);
  });

  it("builds regular and irregular forms", () => {
    expect(inflect("stop", "past")).toBe("stopped");
    expect(inflect("carry", "past")).toBe("carried");
    expect(inflect("lie", "ing")).toBe("lying");
    expect(inflect("run", "ing")).toBe("running");
    expect(inflect("give up", "past")).toBe("gave up");
    expect(inflect("set out", "past")).toBe("set out");
    expect(inflect("happy", "er")).toBe("happier");
    expect(inflect("beautiful", "est")).toBe("most beautiful");
    expect(inflect("wait", "past")).toBe("waited");
  });
});
