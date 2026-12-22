import { readFile } from "node:fs/promises";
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

test("a project keeps a record of how it was written, and saves it as a statement", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet that night.");
  await expect(page.getByText(/Saved$/).first()).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "This project", exact: true }).click();
  const record = page.locator("#record");
  await expect(record).not.toContainText(/\bAI\b/);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    record.getByRole("button", { name: "Save a statement" }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("Untitled novel - how it was written.txt");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toContain("no use of AI in this project since the project was made");
  expect(text).toContain("Book: Book 1, 6 words");
  expect(text).not.toContain("harbor");
});

test("a whole sentence from AI is pointed out before it is accepted", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet that night. Nobody saw the boat come in.");
  await expect(page.getByText(/Saved$/).first()).toBeVisible();
  await page.evaluate(() => {
    const joy = (
      window as unknown as {
        __joyTest: { nodes(): { id: string; kind: string }[]; suggest(item: unknown): void };
      }
    ).__joyTest;
    joy.suggest({
      id: "rev",
      kind: "scene-edit",
      title: "Sharper",
      body: "",
      status: "open",
      sceneId: joy.nodes().find((node) => node.kind === "scene")!.id,
      edits: [
        { find: "quiet", replace: "silent" },
        { find: "Nobody saw the boat come in.", replace: "A lamp moved far out past the point." },
      ],
    });
  });
  const card = page.getByRole("article", { name: "Revision: Sharper" });
  await expect(card.getByText("Writes a whole sentence")).toHaveCount(1, { timeout: 10_000 });
  await expect(card).toContainText("Some publishers, contests and authorship marks ask");
  await card.getByRole("button", { name: "Accept change 2" }).click();
  await expect(card).not.toContainText("Some publishers");
  await card.getByRole("button", { name: "Accept change 1" }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "This project", exact: true }).click();
  await expect(page.locator("#record")).toContainText(
    "1 sentence in the manuscript came mostly or wholly from AI when accepted.",
  );
});
