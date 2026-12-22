import { expect, test, type Page } from "@playwright/test";

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet that night.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png` });
};

test("a book with a date gets a plan for today", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: /^Session goal:/ }).click();
  await page.getByLabel("Book length").fill("1000");
  const day = await page.evaluate(() => {
    const date = new Date(Date.now() + 4 * 86_400_000);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  });
  await page.getByLabel("Finish by").fill(day);
  // 1,000 words over five days.
  await expect(page.getByRole("button", { name: "Today's words: 6 of 200 words" })).toBeVisible();
  await expect(page.getByText("194 more today, 5 writing days left.")).toBeVisible();
  const tomorrow = await page.evaluate(() =>
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].at((new Date().getDay() + 1) % 7),
  );
  await page.getByRole("button", { name: `${tomorrow} off` }).click();
  await expect(page.getByText("244 more today, 4 writing days left.")).toBeVisible();
  await shot(page, "plan");
  await page.keyboard.press("Escape");
  await expect(page.getByText("6 of 250 today · Saved")).toBeVisible();
});

test("the outline opens scenes, keeps synopses, and moves scenes", async ({ page }) => {
  await openDesk(page);
  await page.locator('[aria-label="Actions for Chapter 1"]').click();
  await page.getByRole("button", { name: "Add scene" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Scene 2");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("button", { name: "Manuscript outline" }).click();
  const outline = page.getByRole("region", { name: "Manuscript outline" });
  await outline.getByLabel("Synopsis of Scene 1").fill("Ada waits for the boat.");
  await outline.getByLabel("Synopsis of Chapter 1").fill("The harbor.");
  await outline.getByLabel("Synopsis of Chapter 1").blur();
  await outline.getByRole("button", { name: "Reorder Scene 2" }).focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(150);
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(150);
  await page.keyboard.press("Space");
  await expect(outline.locator(".is-scene h3")).toContainText(["Scene 2", "Scene 1"]);
  await shot(page, "outline");
  await outline.getByRole("button", { name: "Scene 1", exact: true }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Scene 1");
  await expect(page.getByLabel("Scene synopsis")).toHaveValue("Ada waits for the boat.");
});

test("a chapter opens as one page from its name, and focus leaves only the page", async ({
  page,
}) => {
  await openDesk(page);
  await page.locator(".binder-tree").getByTitle("Chapter 1", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to the scene" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the scene" }).click();
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(page.locator(".binder-tree")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Versions" })).toBeHidden();
  await expect(page.locator(".margin")).toBeHidden();
  await expect(page.getByLabel("Manuscript")).toBeVisible();
  await shot(page, "focus");
  await page.getByRole("button", { name: "End focus" }).click();
  await expect(page.locator(".binder-tree")).toBeVisible();
});

test("quotes curl while typing, and a word can be swapped for another", async ({ page }) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await page.keyboard.press("Enter");
  await page.keyboard.type(`"Don't go--" she shouted.`);
  await expect(manuscript).toContainText("“Don’t go—” she shouted.");
  await manuscript
    .locator("p")
    .last()
    .dblclick({ position: { x: 185, y: 14 } });
  await page.evaluate(() => {
    const text = document.querySelector(".manuscript p:last-child")!.firstChild!;
    const at = text.textContent!.indexOf("shouted");
    document.getSelection()!.setBaseAndExtent(text, at, text, at + 7);
  });
  await page.getByRole("button", { name: "Synonyms" }).click();
  const finder = page.getByRole("dialog", { name: "Other words for shouted" });
  await expect(finder.getByRole("button", { name: "yelled", exact: true }).first()).toBeVisible();
  await shot(page, "synonyms");
  await finder.getByRole("button", { name: "yelled", exact: true }).first().click();
  await expect(manuscript).toContainText("“Don’t go—” she yelled.");
});

test("the revision desk keeps passes and to-dos, and goes to what is marked", async ({ page }) => {
  await openDesk(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type("She said [a better line here] and left.");
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.getByRole("button", { name: "Revision desk" }).click();
  const desk = page.getByRole("region", { name: "Revision desk" });
  await desk.getByRole("button", { name: "Set up five passes" }).click();
  await desk.getByRole("button", { name: /People/ }).click();
  await desk.getByLabel("Chapter 1 read for People").check();
  await expect(desk.getByRole("button", { name: "People 1 of 1" })).toBeVisible();
  await desk.getByLabel("New to-do").fill("Check the tide tables");
  await page.keyboard.press("Enter");
  await desk.getByRole("button", { name: "1 waiting in Chapter 1" }).click();
  await shot(page, "revision");
  await desk.getByRole("button", { name: "[a better line here]" }).click();
  await expect(page.getByLabel("Manuscript")).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.getSelection()?.toString()))
    .toBe("[a better line here]");
  await page.keyboard.type("nothing");
  await expect(page.getByLabel("Manuscript")).toContainText("She said nothing and left.");
  await page.getByRole("button", { name: "Back to revision" }).click();
  await expect(desk.getByRole("checkbox", { name: "Check the tide tables" })).toBeVisible();
  await expect(desk.getByText("Clear")).toBeVisible();
});
