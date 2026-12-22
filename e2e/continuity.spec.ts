import { expect, test } from "@playwright/test";

test("a character described two ways in two books is shown with both passages", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Rain fell. Maeve’s green eyes gave nothing away.");
  await expect(page.getByText(/Saved$/).first()).toBeVisible();

  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "New entry" }).click();
  await page.getByRole("button", { name: "Character", exact: true }).click();
  await page.getByLabel("Entry name").fill("Maeve");
  await page.getByLabel("Entry name").blur();
  for (const [tab, begin] of [
    ["Bonds", "Draw a family tree"],
    ["Timelines", "Start a timeline"],
    ["Maps", "Start a map"],
  ] as const) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${tab}.png` });
    await page.getByRole("button", { name: begin }).click();
    await expect(page.getByRole("button", { name: begin })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Continuity", exact: true }).click();
  await expect(page.getByText("No contradictions found.")).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Second Light.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# The Trial\n\nThe hall was cold. Maeve had brown eyes and no answer.\n"),
  });
  await page.getByLabel("Add to book").selectOption("new");
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();

  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "Continuity", exact: true }).click();
  await page.getByLabel("Show contradictions").selectOption("between");
  const pair = page.locator(".passage-pair figure");
  await expect(pair).toHaveCount(2);
  await expect(pair.nth(0)).toContainText("Book 1");
  await expect(pair.nth(0)).toContainText("Maeve’s green eyes gave nothing away.");
  await expect(pair.nth(1)).toContainText("Second Light");
  await expect(pair.nth(1)).toContainText("Maeve had brown eyes and no answer.");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/continuity.png` });

  await page.getByRole("button", { name: "Ignore", exact: true }).click();
  await expect(pair).toHaveCount(0);
  await page.getByText("Set aside 1").click();
  await page.getByRole("button", { name: "Bring back" }).click();
  await pair.nth(1).getByRole("button", { name: "Go to these words" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("The hall was cold.");
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString()))
    .toBe("Maeve had brown eyes");
});
