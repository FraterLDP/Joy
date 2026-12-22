import { expect, test } from "@playwright/test";
import {
  CommentRangeEnd,
  CommentRangeStart,
  CommentReference,
  DeletedTextRun,
  Document,
  InsertedTextRun,
  Packer,
  Paragraph,
  TextRun,
} from "docx";

const by = { author: "Mara Quill", date: "2026-12-01T00:00:00Z" };

test("takes an editor's Word changes one at a time and keeps comments as notes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The colonel refused to see them until morning.");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("They slept by the gate.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();

  const file = await Packer.toBuffer(
    new Document({
      comments: {
        children: [{ id: 0, author: "Mara Quill", children: [new Paragraph("Which gate?")] }],
      },
      sections: [
        {
          children: [
            new Paragraph({
              children: [
                new TextRun("The colonel "),
                new DeletedTextRun({ text: "refused", id: 1, ...by }),
                new InsertedTextRun({ text: "declined", id: 2, ...by }),
                new TextRun(" to see them until "),
                new DeletedTextRun({ text: "morning", id: 3, ...by }),
                new InsertedTextRun({ text: "dawn", id: 4, ...by }),
                new TextRun("."),
              ],
            }),
            new Paragraph({
              children: [
                new TextRun("They slept by "),
                new CommentRangeStart(0),
                new TextRun("the gate"),
                new CommentRangeEnd(0),
                new TextRun({ children: [new CommentReference(0)] }),
                new TextRun("."),
              ],
            }),
          ],
        },
      ],
    }),
  );
  await page.getByLabel("Import new version of Chapter 1").setInputFiles({
    name: "Chapter 1 edited.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: file,
  });

  const review = page.getByRole("region", { name: "Review the new version" });
  await expect(review).toContainText("Changes tracked by Mara Quill.");
  await review.getByText("Show changes").click();
  await expect(review).toContainText("2 of 2 edits taken");
  await review.getByRole("button", { name: "Change “morning” to “dawn”" }).click();
  await expect(review).toContainText("1 of 2 edits taken");
  await expect(review.getByRole("list", { name: "Comments" })).toContainText(
    "Mara Quill: Which gate?",
  );
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/round.png` });
  await review.getByRole("button", { name: "Apply 1 change and 1 margin note" }).click();
  await expect(review.getByRole("status")).toContainText("added 1 margin note");
  await review.getByRole("button", { name: "Back to the page" }).click();

  const manuscript = page.getByLabel("Manuscript");
  await expect(manuscript).toContainText("The colonel declined to see them until morning.");
  await expect(manuscript.locator(".note-anchor")).toHaveText("the gate");
  await expect(page.getByLabel("Margin note", { exact: true })).toHaveValue(
    "Mara Quill: Which gate?",
  );
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/noted.png` });
});
