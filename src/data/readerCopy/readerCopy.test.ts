import { describe, expect, it } from "vitest";
import { readerCopyHtml, readReaderComments } from "./readerCopy";

const copy = {
  bookId: "b",
  copyId: "c",
  title: "Salt & </script><b>",
  author: "",
  hello: "Hi <img src=x>",
  chapterQuestions: ["Still reading?"],
  endQuestions: ["What next?"],
  chapters: [
    { title: "One", scenes: [{ id: "s1", body: "The *boat* came in.\n\n***\n\nIt left." }] },
    { title: "Two", scenes: [{ id: "s2", body: "Done." }] },
  ],
};

describe("the reader copy", () => {
  it("is one page that loads nothing, with the writer's words escaped", () => {
    const html = readerCopyHtml(copy);
    expect(html).toContain("default-src 'none'");
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toContain("<img");
    expect(html).toContain("The <em>boat</em> came in.");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html.match(/data-asked="Still reading\?"/g)).toHaveLength(2);
    expect(html.match(/data-asked="What next\?"/g)).toHaveLength(1);
  });

  it("reads only a comments file, and only the parts it knows", () => {
    expect(() => readReaderComments("hello")).toThrow(/not a comments file/);
    expect(() => readReaderComments('{"comments":[]}')).toThrow(/not a comments file/);
    const read = readReaderComments(
      JSON.stringify({
        joy: "reader-comments",
        reader: " Sam ",
        comments: [
          null,
          { id: "a/../b", text: "Lovely", sceneId: 4, created: "never" },
          { id: "x", text: " " },
        ],
      }),
    );
    expect(read.reader).toBe("Sam");
    expect(read.comments).toHaveLength(1);
    expect(read.comments[0]).toMatchObject({ id: "ab", text: "Lovely", sceneId: "" });
  });
});
