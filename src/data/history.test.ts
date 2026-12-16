import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { bookWordCount, emptyHistory, normalizeHistory, recordWords } from "./history";

describe("book goals and daily history", () => {
  it("adds a day's words and drops a day that returns to zero", () => {
    const once = recordWords(emptyHistory(), "2026-12-12", 400);
    expect(once.days["2026-12-12"]).toBe(400);
    const cut = recordWords(once, "2026-12-12", -400);
    expect(cut.days["2026-12-12"]).toBeUndefined();
    expect(normalizeHistory({ days: { nope: 5, "2026-12-01": 12 }, books: {} }).days).toEqual({
      "2026-12-01": 12,
    });
  });

  it("counts the scenes in one book and stores a target without a streak", async () => {
    const opened = await memoryApi.createProject("/memory", `Goals ${crypto.randomUUID()}`);
    const scene = opened.nodes.find((node) => node.kind === "scene")!;
    const book = opened.nodes.find((node) => node.kind === "book")!;
    await memoryApi.writeScene(opened.path, scene.id, "Four words are here.", 4, null, [], scene);
    const fresh = await memoryApi.openProject(opened.path);
    expect(bookWordCount(fresh.nodes, book.id)).toBe(4);
    const saved = await memoryApi.writeHistory(opened.path, {
      books: { [book.id]: { target: 1000, deadline: "2027-06-01" } },
      days: { "2026-12-12": 4 },
    });
    expect(saved.books[book.id]).toEqual({ target: 1000, deadline: "2027-06-01" });
    expect((await memoryApi.loadHistory(opened.path)).days["2026-12-12"]).toBe(4);
  });
});
