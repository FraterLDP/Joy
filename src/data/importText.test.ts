import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import mammoth from "mammoth";
import { describe, expect, it } from "vitest";
import { FRONT_MATTER_TITLE, headingTitle, htmlToMarkdown, splitManuscript } from "./importText";

describe("splitManuscript", () => {
  it("splits markdown headings and chapter lines into chapters", () => {
    const text = "# Harbor\n\nA start.\n\n## The market\n\nNoise.\n\nChapter 3: Night\n\nQuiet.";
    const chapters = splitManuscript(text);
    expect(chapters.map((chapter) => chapter.title)).toEqual([
      "Harbor",
      "The market",
      "Chapter 3: Night",
    ]);
    expect(chapters[0]?.body).toContain("A start.");
    expect(chapters[2]?.body).toContain("Quiet.");
  });

  it("reads a number line and a name line as one chapter", () => {
    const text = [
      "# Part One",
      "# The Shore",
      "# Prologue",
      "# The Broken Lantern",
      "It began small.",
      "# Chapter One",
      "## The Quiet Harbor",
      "The boats would not start.",
      "Chapter Two",
      "Chapter Three",
      "Three has text and two does not.",
    ].join("\n\n");
    expect(splitManuscript(text)).toEqual([
      { title: "Part One: The Shore", body: "" },
      { title: "Prologue: The Broken Lantern", body: "It began small." },
      { title: "Chapter One: The Quiet Harbor", body: "The boats would not start." },
      { title: "Chapter Two", body: "" },
      { title: "Chapter Three", body: "Three has text and two does not." },
    ]);
  });

  it("joins one Heading 1 with the one Heading 2 below it, and no more", () => {
    const titles = (text: string) => splitManuscript(text).map((chapter) => chapter.title);
    expect(
      titles(
        "# Chapter 18A\n\n## Low Tide\n\nText.\n\n# From the Almanac\n\n## The Frost\n\nText.",
      ),
    ).toEqual(["Chapter 18A: Low Tide", "From the Almanac: The Frost"]);
    expect(titles("# Harbor\n\n## The market\n\nText.\n\n## The ferry\n\nText.")).toEqual([
      "Harbor",
      "The market",
      "The ferry",
    ]);
  });

  it("does not take a part's first chapter for the part's name", () => {
    const chapters = splitManuscript("# Part One\n\n# The ferry\n\nShe came by water.");
    expect(chapters.map((chapter) => chapter.title)).toEqual(["Part One", "The ferry"]);
  });

  it("keeps a heading-free file as one opening", () => {
    expect(splitManuscript("Just a page of prose.").map((chapter) => chapter.title)).toEqual([
      "Opening",
    ]);
  });

  it("brings text before the first heading in as front matter, not a chapter", () => {
    const text =
      "THE HALLOWED VEIL\n\nCopyright 2026. All rights reserved.\n\nChapter One\n\nThe rain fell.";
    const chapters = splitManuscript(text);
    expect(chapters[0]).toEqual({
      title: FRONT_MATTER_TITLE,
      body: "THE HALLOWED VEIL\n\nCopyright 2026. All rights reserved.",
      frontMatter: true,
    });
    expect(chapters[1]).toEqual({ title: "Chapter One", body: "The rain fell." });
    expect(chapters.filter((chapter) => chapter.frontMatter)).toHaveLength(1);
  });

  it("finds spelled-out, bold and section headings in one manuscript", () => {
    const text = [
      "**Prologue**",
      "Before.",
      "**Chapter One**",
      "First.",
      "Chapter Forty-Seven: The Last Bell",
      "Late.",
      "Interlude",
      "Between.",
      "Epilogue",
      "After.",
    ].join("\n\n");
    expect(splitManuscript(text).map((chapter) => chapter.title)).toEqual([
      "Prologue",
      "Chapter One",
      "Chapter Forty-Seven: The Last Bell",
      "Interlude",
      "Epilogue",
    ]);
  });
});

describe("headingTitle", () => {
  it.each([
    ["Chapter 7", "Chapter 7"],
    ["Part IV", "Part IV"],
    ["Chapter Forty-Seven", "Chapter Forty-Seven"],
    ["chapter twenty one", "Chapter Twenty One"],
    ["CHAPTER ONE HUNDRED AND TWO", "Chapter One Hundred and Two"],
    ["**Chapter One**", "Chapter One"],
    ["__Chapter Two__", "Chapter Two"],
    ["**Chapter Three:** *The Grove*", "Chapter Three: The Grove"],
    ["# **Chapter Four**", "Chapter Four"],
    ["Prologue", "Prologue"],
    ["Prologue: The Fall of Carn Dubh", "Prologue: The Fall of Carn Dubh"],
    ["Interlude II", "Interlude II"],
    ["EPILOGUE", "Epilogue"],
    ["Chapter I.]", "Chapter I"],
    ["CHAPTER II.", "Chapter II"],
  ])("reads %j as %j", (line, title) => {
    expect(headingTitle(line)).toBe(title);
  });

  it.each([
    "Chapter and verse were her trade, and she had read every one of them twice over before dawn came.",
    "The chapter ended.",
    "Prologues bored her.",
    "Partly cloudy.",
    "Chapters",
  ])("leaves prose alone: %j", (line) => {
    expect(headingTitle(line)).toBeNull();
  });
});

describe("htmlToMarkdown", () => {
  it("keeps paragraphs, headings, line breaks, italics and bold apart", () => {
    const html =
      "<h1>The Hallowed Veil</h1><p>By Anon</p><p><strong>Chapter One</strong></p>" +
      "<p>The rain had <em>always</em> fallen.</p><p>She knew it<br />and waited.</p>" +
      "<h2>Notes</h2><p>Tom &amp; Jerry&#39;s <strong>bold </strong>word.</p>";
    expect(htmlToMarkdown(html)).toBe(
      [
        "# The Hallowed Veil",
        "By Anon",
        "**Chapter One**",
        "The rain had *always* fallen.",
        "She knew it\nand waited.",
        "## Notes",
        "Tom & Jerry's **bold** word.",
      ].join("\n\n"),
    );
  });

  it("drops empty emphasis instead of writing stray marks", () => {
    expect(htmlToMarkdown("<p>One<strong> </strong>two<em></em>.</p>")).toBe("One two.");
  });
});

describe("Word import", () => {
  // docxToMarkdown hands mammoth an ArrayBuffer, which only its browser build reads.
  // Under Node the same converter takes a Buffer, then the same htmlToMarkdown step runs.
  it("splits a Word manuscript into its chapters", async () => {
    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: "The Hallowed Veil", heading: HeadingLevel.TITLE }),
            new Paragraph("Copyright 2026."),
            new Paragraph({ children: [new TextRun({ text: "Chapter One", bold: true })] }),
            new Paragraph({
              children: [
                new TextRun("The rain had "),
                new TextRun({ text: "always", italics: true }),
                new TextRun(" fallen."),
              ],
            }),
            new Paragraph("A second paragraph."),
            new Paragraph({ text: "Chapter Two", heading: HeadingLevel.HEADING_1 }),
            new Paragraph("Dry at last."),
          ],
        },
      ],
    });
    const buffer = await Packer.toBuffer(doc);
    const { value } = await mammoth.convertToHtml({ buffer });
    const markdown = htmlToMarkdown(value);
    const chapters = splitManuscript(markdown);
    expect(chapters.map((chapter) => chapter.title)).toEqual([
      FRONT_MATTER_TITLE,
      "Chapter One",
      "Chapter Two",
    ]);
    expect(chapters[1]?.body).toBe("The rain had *always* fallen.\n\nA second paragraph.");
    expect(chapters[2]?.body).toBe("Dry at last.");
  });
});
