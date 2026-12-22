import { expect, test } from "@playwright/test";
import { Document, HeadingLevel, ImageRun, Packer, Paragraph } from "docx";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("the sample book opens with scenes, notes, a plot, people and a library page", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample book" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Mind the fourth step");
  await expect(page.getByText("This is a margin note.")).toBeVisible();
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await expect(page.getByText("The lamp is warm")).toBeVisible();
  await expect(page.getByText("Next morning")).toBeVisible();
  await page.getByRole("button", { name: "World", exact: true }).click();
  await expect(page.getByText("Tam Reddy").first()).toBeVisible();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.getByText("About this sample").first()).toBeVisible();
});

test("a problem report holds nothing from the book", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "Try a sample book" }).click();
  await page.getByLabel("Manuscript").waitFor();
  const outside: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://localhost")) outside.push(request.url());
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByLabel("What happened, and what did you expect?").fill("The board froze.");
  await page.getByRole("button", { name: "Copy the report" }).click();
  await expect(page.getByText("Copied. Paste it into an email or a message.")).toBeVisible();
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain("The board froze.");
  expect(report).toContain("classic edition");
  expect(report).not.toMatch(/Orla|Kettle|Sample|\/memory/);
  expect(outside).toEqual([]);
});

test("a Word file brings its pictures into the book", async ({ page }) => {
  const buffer = await Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: "Chapter One", heading: HeadingLevel.HEADING_1 }),
            new Paragraph("The map was old."),
            new Paragraph({
              children: [
                new ImageRun({
                  type: "png",
                  data: PNG,
                  transformation: { width: 40, height: 40 },
                  altText: { name: "", title: "", description: "The harbor" },
                }),
              ],
            }),
            new Paragraph("She folded it."),
          ],
        },
      ],
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Import a manuscript" }).click();
  await page.getByLabel("Choose a manuscript").setInputFiles({
    name: "Harbor.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer,
  });
  await page.getByRole("button", { name: "Import and open" }).click();
  const manuscript = page.getByLabel("Manuscript");
  await expect(manuscript).toContainText("She folded it.");
  await expect(manuscript.locator("img[src^='data:image/png']")).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
