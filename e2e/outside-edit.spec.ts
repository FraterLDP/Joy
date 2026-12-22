import { expect, test, type Page } from "@playwright/test";

interface Joy {
  nodes: () => { id: string; kind: string }[];
  editOutside: (id: string, body: string) => void;
  body: (id: string) => string;
}

const body = (page: Page, id: string) =>
  page.evaluate((scene) => (window as unknown as { __joyTest: Joy }).__joyTest.body(scene), id);

const editOutside = (page: Page, id: string, text: string) =>
  page.evaluate(
    ([scene = "", next = ""]) =>
      (window as unknown as { __joyTest: Joy }).__joyTest.editOutside(scene, next),
    [id, text],
  );

const goTo = (page: Page, title: string) =>
  page.getByRole("button", { name: title, exact: true }).first().click();

async function retype(page: Page, text: string) {
  await page.getByLabel("Manuscript").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(text);
}

/** A project with two scenes, open on the first, which holds one saved sentence. */
async function openDraft(page: Page): Promise<string> {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").fill("Written in Joy.");
  const id = await page.evaluate(
    () =>
      (window as unknown as { __joyTest: Joy }).__joyTest
        .nodes()
        .find((node) => node.kind === "scene")?.id ?? "",
  );
  await expect.poll(() => body(page, id)).toBe("Written in Joy.");
  await page.getByLabel("Actions for Chapter 1").click();
  await page.getByRole("button", { name: "Add scene" }).click();
  await expect(page.getByRole("button", { name: "Scene 2", exact: true }).first()).toBeVisible();
  await goTo(page, "Scene 1");
  await expect(page.getByLabel("Manuscript")).toHaveText("Written in Joy.");
  return id;
}

test("a file changed outside Joy wins when the scene is opened", async ({ page }) => {
  const id = await openDraft(page);
  await goTo(page, "Scene 2");
  await expect(page.getByLabel("Manuscript")).not.toHaveText("Written in Joy.");
  await editOutside(page, id, "Edited in *another* app.\n\nA second line.");

  await goTo(page, "Scene 1");
  await expect(page.getByLabel("Manuscript")).toContainText("Edited in another app.");
  await expect(page.getByLabel("Manuscript")).not.toContainText("Written in Joy.");
  await expect(page.getByText("Joy's earlier text is in Versions")).toBeVisible();
  expect(await body(page, id)).toBe("Edited in *another* app.\n\nA second line.");
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByText("Before a change outside Joy")).toBeVisible();

  // It happened once. Opening the scene again raises nothing new.
  await goTo(page, "Scene 2");
  await goTo(page, "Scene 1");
  await expect(page.getByLabel("Manuscript")).toContainText("Edited in another app.");
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByText("Before a change outside Joy")).toHaveCount(1);
});

test("a file changed while the scene is open is kept as a version", async ({ page }) => {
  const id = await openDraft(page);
  await editOutside(page, id, "Edited in another app.");
  await retype(page, "Written in Joy, again.");
  await expect.poll(() => body(page, id)).toBe("Written in Joy, again.");
  await expect(page.getByText("changed outside Joy while it was open")).toBeVisible();
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Changed outside Joy/ })).toHaveCount(1);

  // Joy's own later saves are not outside changes.
  await page.keyboard.press("Escape");
  await retype(page, "And once more.");
  await expect.poll(() => body(page, id)).toBe("And once more.");
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Changed outside Joy/ })).toHaveCount(1);
});

test("looking at a scene does not write its file", async ({ page }) => {
  const id = await openDraft(page);
  await editOutside(page, id, "Changed while Joy only looks.");
  await page.waitForTimeout(900);
  await goTo(page, "Scene 2");
  await expect(page.getByLabel("Manuscript")).not.toContainText("Written in Joy.");
  expect(await body(page, id)).toBe("Changed while Joy only looks.");
});

test("the chapter page settles on Saved", async ({ page }) => {
  const id = await openDraft(page);
  await page.getByLabel("Actions for Chapter 1").click();
  await page.getByRole("button", { name: "Edit as one chapter" }).click();
  const chapter = page.getByLabel("Chapter", { exact: true });
  await expect(chapter).toContainText("Written in Joy.");
  await expect(page.getByText("Unsaved")).toHaveCount(0);
  await chapter.getByText("Written in Joy.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" More.");
  await expect.poll(() => body(page, id)).toBe("Written in Joy. More.");
  await expect(page.getByText("Unsaved")).toHaveCount(0);
});

test("coming back to the window shows what another computer wrote", async ({ page }) => {
  const id = await openDraft(page);
  await editOutside(page, id, "Written on the laptop.");
  await page.evaluate(() =>
    (
      window as unknown as { __joyTest: { openElsewhere: (name: string) => void } }
    ).__joyTest.openElsewhere("LAPTOP"),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByLabel("Manuscript")).toHaveText("Written on the laptop.");
  await expect(page.getByText(/This project is open on LAPTOP too/)).toBeVisible();
  // Words that are not saved yet are never replaced. Both texts are kept.
  await page.getByLabel("Manuscript").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" And here.");
  await editOutside(page, id, "The laptop again.");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => body(page, id)).toBe("Written on the laptop. And here.");
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("button", { name: /Changed outside Joy/ })).toBeVisible();
});
