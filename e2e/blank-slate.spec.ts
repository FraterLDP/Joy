import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const leaked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return;
    leaked.push(url.href);
  });
  (page as unknown as { __leaked?: string[] }).__leaked = leaked;
});

test.afterEach(async ({ page }) => {
  const leaked = (page as unknown as { __leaked?: string[] }).__leaked ?? [];
  expect(leaked, "Blank Slate made a network call").toEqual([]);
});

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
}

test("Blank Slate keeps a session, banks an idea and sends it into the book", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Blank Slate", exact: true }).click();
  await page.getByRole("button", { name: "Start writing" }).click();

  const slate = page.getByLabel("Free writing");
  await slate.click();
  await page.keyboard.insertText("A drifter rides into Silverton.");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.insertText("The well has gone dry.");
  await expect(page.getByText("2 ideas in this session")).toBeVisible();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Bank it" }).first().click();
  await page.getByRole("button", { name: "Idea bank (1)" }).click();
  await expect(page.getByText("A drifter rides into Silverton.")).toBeVisible();

  await page.getByRole("button", { name: "Send to a book" }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText(/The session is unchanged/)).toBeVisible();

  await page.getByRole("button", { name: "Sessions", exact: true }).click();
  await expect(slate).toHaveValue(/A drifter rides into Silverton\.[\s\S]*The well has gone dry\./);
});
