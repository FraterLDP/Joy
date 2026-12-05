import { describe, expect, it } from "vitest";
import { FIRST_BOOK_TITLE, memoryApi } from "./memory";

describe("a new project", () => {
  it("names its first book on its own, so the binder does not repeat the series name", async () => {
    const name = `The Hallowed Veil ${crypto.randomUUID()}`;
    const opened = await memoryApi.createProject("/memory", name);
    const series = opened.nodes.filter((node) => node.kind === "series");
    const books = opened.nodes.filter((node) => node.kind === "book");
    expect(series.map((node) => node.title)).toEqual([name]);
    expect(books.map((node) => node.title)).toEqual([FIRST_BOOK_TITLE]);
    const titles = opened.nodes.filter((node) => node.kind !== "scene").map((node) => node.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});
