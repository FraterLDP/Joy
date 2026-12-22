import { expect, test, type Page } from "@playwright/test";

async function start(page: Page, kind: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByText(kind, { exact: true }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await expect(page.locator(".manuscript")).toBeVisible();
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/types-${name}.png` });
};

test("a script is laid out as it is typed, and goes out as a script", async ({ page }) => {
  await start(page, "Script");
  await expect(page.getByRole("button", { name: "Page Design" })).toHaveCount(0);
  const manuscript = page.locator(".manuscript");
  await manuscript.click();
  await page.keyboard.type("INT. LIGHTHOUSE - NIGHT");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Rain on the glass.");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("June");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("quietly");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("You said the lamp was out.");
  await expect(page.locator(".script-heading")).toHaveText("INT. LIGHTHOUSE - NIGHT");
  await expect(page.locator(".script-character")).toHaveText("@June");
  await expect(page.locator(".script-parenthetical")).toHaveText("(quietly)");
  await expect(page.locator(".script-dialogue")).toHaveText("You said the lamp was out.");
  await expect(page.getByRole("button", { name: "Dialogue" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Transition" }).click();
  await page.keyboard.type("Cut to");
  await expect(page.locator(".script-transition")).toHaveText(">Cut to");
  await shot(page, "script");
  await page.keyboard.press("ControlOrMeta+s");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("1 script page, about 1 minute on screen.")).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await shot(page, "script-publish");
  await page.getByRole("button", { name: "Final Draft" }).click();
  await page.getByRole("button", { name: "Export Final Draft" }).click();
  await expect(page.getByText("Saved the Final Draft file.")).toBeVisible();
  await page.getByRole("button", { name: /Sell the script/ }).click();
  await expect(page.getByRole("button", { name: "Logline" })).toBeVisible();
});

test("a script file opens as a script, scene by scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import a manuscript" }).click();
  await page.getByLabel("Choose a manuscript").setInputFiles({
    name: "Low Water.fountain",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "Title: Low Water\n\nINT. HALL - DAY\n\nBOB\nHello.\n\nEXT. SEA - NIGHT\n\nWaves.",
    ),
  });
  await expect(page.getByLabel("Kind of project")).toHaveValue("script");
  await page.getByRole("button", { name: "Import and open" }).click();
  await expect(page.locator(".script-dialogue")).toHaveText("Hello.");
  await expect(page.getByRole("button", { name: "EXT. SEA - NIGHT", exact: true })).toBeVisible();
});

test("nonfiction has sections, sources and numbered notes", async ({ page }) => {
  await start(page, "Nonfiction");
  await expect(page.getByRole("button", { name: "Section 1", exact: true })).toBeVisible();
  const manuscript = page.locator(".manuscript");
  await manuscript.click();
  await page.keyboard.type("Water rises twice a day.");
  await page.keyboard.press("Shift+Home");
  await page.getByRole("button", { name: "Numbered note" }).click();
  await page.keyboard.type("Smith, p. 4.");
  await expect(page.locator(".source-note")).toHaveText("^[Smith, p. 4.]");
  await shot(page, "note");
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page
    .getByRole("button", { name: /^New entry|^Add/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Source" }).first()).toBeVisible();
  await shot(page, "sources");
});

test("one story of a collection can go out alone", async ({ page }) => {
  await start(page, "Short stories");
  await page.locator(".manuscript").click();
  await page.keyboard.type("A very short story.");
  await page.keyboard.press("ControlOrMeta+s");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByLabel("What to send").selectOption({ label: "Story 1" });
  await expect(page.getByText("Send to a magazine")).toBeVisible();
  await expect(page.getByRole("img", { name: /Preview of page/ })).toBeVisible();
  await shot(page, "story");
});

test("a template file adds its beat sheet and entry type to a project", async ({ page }) => {
  await start(page, "Memoir");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "This project" }).click();
  await expect(page.getByLabel("Kind of project")).toHaveValue("memoir");
  await page.getByRole("button", { name: "Save my templates" }).click();
  await expect(page.getByText("There is nothing to share yet.")).toBeVisible();
  await page.getByLabel("Choose a template file").setInputFiles({
    name: "heist.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        joyTemplates: 1,
        beatSheets: [{ name: "Heist", beats: [{ name: "The crew", detail: "" }] }],
        entryTypes: [{ name: "Ship", fields: [{ label: "Flag" }] }],
      }),
    ),
  });
  await expect(page.getByText("This file has 1 beat sheet and 1 World entry type.")).toBeVisible();
  await shot(page, "templates");
  await page.getByRole("button", { name: "Add to this project" }).click();
  await expect(page.getByText("Added 1 beat sheet and 1 World entry type.")).toBeVisible();
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await page.getByRole("button", { name: "Beat sheets" }).click();
  await expect(page.getByRole("button", { name: /Heist/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Then and now, braided/ })).toBeVisible();
});
