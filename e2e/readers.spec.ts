import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("a reader comments in the browser and it comes back to the margin", async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet. Nobody saw the boat come in.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: /Give to beta readers/ }).click();
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save the reader copy" }).click(),
  ]);
  expect(saved.suggestedFilename()).toBe("Book 1 - reader copy.html");
  const file = info.outputPath("copy.html");
  await saved.saveAs(file);

  const reader = await context.newPage();
  const asked: string[] = [];
  reader.on("request", (request) => asked.push(request.url()));
  await reader.goto(`file://${file}`);
  await reader.getByLabel("Your name").fill("Sam");
  await reader.getByText("Nobody saw the boat").click();
  await reader.getByLabel("Your comment").fill("Who is watching, then?");
  await reader.getByRole("button", { name: "Keep comment" }).click();
  await reader.getByLabel(/Did you want to keep reading/).fill("Yes");
  if (process.env.SHOT) await reader.screenshot({ path: `${process.env.SHOT}/reader.png` });
  await reader.reload();
  await expect(reader.getByText("Who is watching, then?")).toBeVisible();
  await expect(reader.getByText("2 comments kept here.")).toBeVisible();
  const [back] = await Promise.all([
    reader.waitForEvent("download"),
    reader.getByRole("button", { name: "Send comments" }).click(),
  ]);
  expect(back.suggestedFilename()).toBe("Book 1 - comments from Sam.txt");
  const comments = await readFile(await back.path());
  expect(asked.filter((url) => !/^(file|blob):/.test(url))).toEqual([]);
  await reader.close();

  const upload = { name: "sam.txt", mimeType: "text/plain", buffer: comments };
  await page.getByLabel("Comment files from readers").setInputFiles(upload);
  await expect(page.getByText(/2 comments are now in the margins, from Sam/)).toBeVisible();
  await page.getByLabel("Comment files from readers").setInputFiles(upload);
  await expect(page.getByText(/2 were already there/)).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/readers.png` });
  await page.locator(".nav-item").filter({ hasText: "Write" }).click();
  await expect(page.getByRole("textbox", { name: "Margin note" }).first()).toHaveValue(
    "Sam: Who is watching, then?",
  );
  await expect(page.locator(".note-anchor")).toContainText("The harbor was quiet.");
});
