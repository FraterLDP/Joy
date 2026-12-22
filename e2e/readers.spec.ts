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

test("a visit that cannot see the kept comments does not write over them", async ({
  page,
  context,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("joy-wizard", "done"));
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: /Give to beta readers/ }).click();
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save the reader copy" }).click(),
  ]);
  const file = info.outputPath("copy.html");
  await saved.saveAs(file);

  const visit = async (comment: string, blind: boolean) => {
    const tab = await context.newPage();
    // A browser that says, for this visit, that nothing is kept. Writing still works.
    if (blind) {
      await tab.addInitScript(() => {
        const real = Object.keys;
        Object.keys = (value: object) => (value === localStorage ? [] : real(value));
      });
    }
    await tab.goto(`file://${file}`);
    await tab.getByText("The harbor was quiet").click();
    await tab.getByLabel("Your comment").fill(comment);
    await tab.getByRole("button", { name: "Keep comment" }).click();
    await tab.waitForTimeout(300);
    await tab.close();
  };
  await visit("The first thought.", false);
  await visit("The second thought.", true);
  const last = await context.newPage();
  await last.goto(`file://${file}`);
  await expect(async () => {
    await last.reload();
    await expect(last.getByText("The first thought.")).toBeVisible({ timeout: 500 });
    await expect(last.getByText("The second thought.")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
});
