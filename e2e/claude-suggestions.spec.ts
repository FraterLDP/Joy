import { expect, test, type Page } from "@playwright/test";

type Joy = {
  __joyTest: {
    nodes: () => { id: string; kind: string; title: string; parentId: string | null }[];
    suggest: (item: Record<string, unknown>) => void;
    suggestions: () => { items: { id: string; status: string; edits?: { status?: string }[] }[] };
  };
};

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
}

async function nodes(page: Page) {
  return page.evaluate(() => (window as unknown as Joy).__joyTest.nodes());
}

async function suggest(page: Page, item: Record<string, unknown>) {
  await page.evaluate((value) => (window as unknown as Joy).__joyTest.suggest(value), item);
}

test("a revision from Claude waits in the margin and changes the scene only when accepted", async ({
  page,
}) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  await page.keyboard.insertText("Maeve came down the hill. She was tired and the rain was cold.");
  await expect(page.getByText("Saved")).toBeVisible();
  const scene = (await nodes(page)).find((node) => node.kind === "scene");
  expect(scene).toBeTruthy();

  await suggest(page, {
    id: "rev-1",
    kind: "scene-edit",
    title: "Sharper arrival",
    body: "",
    status: "open",
    sceneId: scene!.id,
    sceneTitle: scene!.title,
    edits: [
      { find: "came down the hill", replace: "stumbled down the hill" },
      { find: "She was tired and the", replace: "The" },
      { find: "a passage that is not there", replace: "anything" },
    ],
  });

  const card = page.getByRole("article", { name: "Revision: Sharper arrival" });
  await expect(card).toBeVisible({ timeout: 10_000 });
  await expect(card.locator("del").first()).toHaveText("came");
  await expect(card.locator("ins").first()).toHaveText("stumbled");
  await expect(card.getByText("This passage changed since Claude suggested it.")).toBeVisible();
  // Nothing has changed yet.
  await expect(manuscript).toContainText("Maeve came down the hill.");

  await card.getByRole("button", { name: "Accept change 1" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Maeve stumbled down the hill.");
  await expect(page.getByLabel("Manuscript")).toContainText("She was tired");
  await expect(page.getByText(/A snapshot of the earlier text is in Versions/)).toBeVisible();

  // The editor keeps working after the change.
  await page.getByLabel("Manuscript").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Then the bell rang.");
  await expect(page.getByText("Saved")).toBeVisible();

  await card.getByRole("button", { name: "Reject change 2" }).click();
  await card.getByRole("button", { name: "Reject change 3" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByLabel("Manuscript")).toContainText("She was tired");
  await expect(page.getByLabel("Manuscript")).toContainText("Then the bell rang.");

  const stored = await page.evaluate(() => (window as unknown as Joy).__joyTest.suggestions());
  expect(stored.items[0].status).toBe("accepted");
  expect(stored.items[0].edits?.map((edit) => edit.status)).toEqual([
    "accepted",
    "rejected",
    "rejected",
  ]);

  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("button", { name: /Before Claude's revision/ })).toBeVisible();
});

test("other suggestions wait under Settings and land where they belong", async ({ page }) => {
  await openDesk(page);
  const chapter = (await nodes(page)).find((node) => node.kind === "chapter");
  await suggest(page, {
    id: "new-1",
    kind: "scene-new",
    title: "The bell tower",
    body: "The bell had not rung in a hundred years.",
    status: "open",
    chapterId: chapter!.id,
    chapterTitle: chapter!.title,
  });
  await suggest(page, {
    id: "canon-1",
    kind: "canon",
    title: "Brigid",
    body: "Keeper of the flame.",
    status: "open",
    entryType: "place",
  });
  await expect(page.getByRole("button", { name: "2 suggestions from Claude" })).toBeVisible({
    timeout: 10_000,
  });
  await page.getByRole("button", { name: "2 suggestions from Claude" }).click();
  const scene = page.getByRole("article", { name: "New scene: The bell tower" });
  await expect(scene).toBeVisible();
  await scene.getByRole("button", { name: "Accept" }).click();
  await expect(page.getByText("Added The bell tower to")).toBeVisible();
  const canon = page.getByRole("article", { name: "Canon: Brigid" });
  await canon.getByRole("button", { name: "Reject" }).click();
  await expect(canon).toHaveCount(0);
  await expect(page.getByText("No suggestions waiting.")).toBeVisible();

  // The new scene is in the binder and opens with its text.
  await page.getByRole("button", { name: "Composition" }).click();
  await page.locator(".binder-tree").getByText("The bell tower").click();
  await expect(page.getByLabel("Manuscript")).toContainText(
    "The bell had not rung in a hundred years.",
  );
});
