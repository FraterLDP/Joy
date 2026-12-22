import { describe, expect, it } from "vitest";
import { memoryApi } from "@/persistence/memory";
import { emptyBookCompile, normalizeCompile } from "./compile";

it("keeps a script's title page, and a proposal of thousands of words", () => {
  const book = { ...emptyBookCompile(), contact: "ada@example.com" };
  const synopsis = "word ".repeat(9000).trim();
  const { books } = normalizeCompile({ books: { a: book, b: { ...book, contact: "", synopsis } } });
  expect(books.a?.contact).toBe("ada@example.com");
  expect(books.b?.synopsis).toBe(synopsis);
});

describe("compile file", () => {
  it("keeps a book's pages and drops a blank or unknown preset", () => {
    const file = normalizeCompile({
      books: {
        "book-1": {
          preset: "print",
          penName: " A. Writer ",
          dedication: "For Ada.",
          copyright: "Copyright 2026.",
          acknowledgments: "",
          about: "Lives by the harbor.",
        },
        blank: {
          preset: "nope",
          penName: "",
          dedication: "  ",
          copyright: "",
          acknowledgments: "",
          about: "",
          alsoBy: "",
          trim: "",
          bleed: false,
          customWidth: 0,
          customHeight: 0,
          interior: "",
        },
      },
    });
    expect(file.books["book-1"]).toMatchObject({
      preset: "print",
      penName: "A. Writer",
      dedication: "For Ada.",
    });
    expect(file.books.blank).toBeUndefined();
  });

  it("keeps a known book font and drops an unknown one", () => {
    const file = normalizeCompile({
      books: {
        chosen: {
          penName: "A. Writer",
          bodyFont: "eb-garamond",
          headingFont: "dejavu",
        },
        unknown: {
          penName: "A. Writer",
          bodyFont: "comic-sans",
          headingFont: "alegreya",
        },
        defaults: {
          bodyFont: "literata",
          headingFont: "source-sans-3",
        },
      },
    });
    expect(file.books.chosen).toMatchObject({
      bodyFont: "eb-garamond",
      headingFont: "dejavu",
    });
    expect(file.books.unknown).toMatchObject({ bodyFont: "", headingFont: "alegreya" });
    expect(file.books.defaults).toBeUndefined();
  });

  it("treats a missing file as no choices", () => {
    expect(normalizeCompile(null)).toEqual({ books: {} });
  });

  it("stores a book's pages in the project and reloads them", async () => {
    const opened = await memoryApi.createProject("/tmp", "Compile");
    const book = opened.nodes.find((node) => node.kind === "book");
    expect(book).toBeTruthy();
    await memoryApi.writeCompile(opened.path, {
      books: {
        [book!.id]: {
          preset: "submission",
          penName: "A. Writer",
          dedication: "For Ada.",
          copyright: "",
          acknowledgments: "The readers.",
          about: "",
          alsoBy: "",
          trim: "",
          bleed: false,
          customWidth: 0,
          customHeight: 0,
          interior: "",
          bodyFont: "",
          headingFont: "",
          sceneBreaks: true,
          chapterHeadings: true,
          frontMatter: true,
          page: "letter",
          sceneBreakMark: "#",
        },
      },
    });
    const loaded = await memoryApi.loadCompile(opened.path);
    expect(loaded.books[book!.id]?.dedication).toBe("For Ada.");
    expect(loaded.books[book!.id]?.preset).toBe("submission");
  });
});
