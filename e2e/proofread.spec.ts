import { expect, test, type Page } from "@playwright/test";

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
}

const grammar = (page: Page, text: string) =>
  page.locator(".proofread-grammar").filter({ hasText: text });
const spelling = (page: Page) => page.locator(".proofread-spelling");

test("grammar slips are marked, fixed, and undone, without a network call", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["data:", "blob:"].includes(url.protocol) || url.hostname === "localhost") return;
    outside.push(url.href);
  });
  await openDesk(page);
  await page.keyboard.insertText("He could of left. I think your not ready.");
  await expect(grammar(page, "could of")).toBeVisible({ timeout: 20_000 });
  await expect(grammar(page, "your")).toBeVisible();

  await grammar(page, "could of").click();
  const dialog = page.getByRole("dialog", { name: "Grammar suggestions" });
  await dialog.getByRole("button", { name: "could have", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("He could have left.");
  await expect(grammar(page, "could")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(grammar(page, "could of")).toBeVisible();
  expect(outside).toEqual([]);
});

test("a finding ignored here stays ignored when the scene is opened again", async ({ page }) => {
  await openDesk(page);
  await page.keyboard.insertText("He could of left. She could of stayed.");
  await expect(grammar(page, "could of")).toHaveCount(2, { timeout: 20_000 });
  await grammar(page, "could of").first().click();
  await page.getByRole("button", { name: "Ignore here" }).click();
  await expect(grammar(page, "could of")).toHaveCount(1);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("He could of left.");
  await expect(grammar(page, "could of")).toHaveCount(1);
});

test("spelling follows the English the writer picks, and invented names settle", async ({
  page,
}) => {
  await openDesk(page);
  await page.keyboard.insertText("The grey colour of teh sky over Veldris");
  await expect(spelling(page)).toHaveText(["teh", "Veldris"]);
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.insertText("was gone. Veldris fell. Veldris burned.");
  await expect(spelling(page)).toHaveText(["teh"]);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("English spelling").selectOption("american");
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await expect(spelling(page)).toHaveText(["grey", "colour", "teh"]);
});

test("the chapter page is checked too, and its scene lines are left alone", async ({ page }) => {
  await openDesk(page);
  await page.keyboard.insertText("He could of left teh harbor.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByLabel("Actions for Chapter 1").click();
  await page.getByRole("button", { name: "Edit as one chapter" }).click();
  const chapter = page.getByRole("textbox", { name: "Chapter" });
  await expect(grammar(page, "could of")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-proofread-id]")).toHaveText(["could of", "teh"]);

  await spelling(page).click();
  await page
    .getByRole("dialog", { name: "Spelling suggestions" })
    .getByRole("button", { name: "the", exact: true })
    .click();
  await expect(chapter).toContainText("left the harbor.");
  await page.keyboard.press("Control+z");
  await expect(chapter).toContainText("left teh harbor.");
  // Undo stops at the chapter as it was opened.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(chapter).toContainText("::: joy-scene");
  await expect(chapter).toContainText("left teh harbor.");

  await grammar(page, "could of").click();
  await page.getByRole("button", { name: "could have", exact: true }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "Back to the scene" }).click();
  await expect(page.getByLabel("Manuscript")).toHaveText("He could have left teh harbor.");
  // Typing on carries on from the chapter's text, not from the scene as it was before.
  await page.getByLabel("Manuscript").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText(" It was late.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByLabel("Actions for Chapter 1").click();
  await page.getByRole("button", { name: "Edit as one chapter" }).click();
  await expect(chapter).toContainText("He could have left teh harbor. It was late.");
});
