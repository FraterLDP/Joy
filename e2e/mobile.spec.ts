import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const folder = "phone-screens";
for (const theme of ["light", "dark"] as const) {
  test("phone companion in " + theme, async ({ page }, info) => {
    const leaked: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (
        !["localhost", "127.0.0.1"].includes(u.hostname) &&
        !["blob:", "data:"].includes(u.protocol)
      )
        leaked.push(r.url());
    });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    async function shot(name: string) {
      if (info.project.name === "iPhone 15" && process.env.JOY_SCREENSHOTS) {
        await mkdir(folder, { recursive: true });
        await page.screenshot({
          path: folder + "/" + name + "-" + theme + ".png",
          animations: "disabled",
          scale: "css",
        });
      }
    }
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await shot("welcome");
    await page.getByLabel("Project name").fill("Lantern Street");
    await button("New project").click();
    await button("Book").click();
    await shot("book");
    await page.locator(".book-row[data-current=true] button").first().click();
    await page.getByLabel("Scene title").fill("The last lantern");
    const editor = page.getByLabel("Manuscript");
    await editor.fill("Mara crossed the square before the lamps went out.");
    await editor.blur();
    await shot("write");
    await editor.click();
    await page.keyboard.press("End");
    await button("Bold").click();
    await page.keyboard.type(" Footsteps.");
    await expect(editor.locator("strong")).toContainText("Footsteps.");
    await shot("format");
    await page.getByRole("button", { name: /^Notes/ }).click();
    await page.getByLabel("Quick capture").fill("Who left the lantern burning?");
    await button("Keep thought").click();
    await expect(page.getByRole("textbox", { name: "Margin note", exact: true })).toHaveValue(
      "Who left the lantern burning?",
    );
    await shot("notes");
    await button("Close notes").click();
    await button("World").click();
    await button("New entry").click();
    await button("Character").click();
    await page.getByLabel("Entry name").fill("Mara");
    await page.getByLabel("Entry name").blur();
    await shot("entry");
    await button("← World").click();
    await shot("world");
    await page.getByRole("button", { name: /Mara.*Character/i }).click();
    await expect(page.getByLabel("Entry name")).toHaveValue("Mara");
    await button("← World").click();
    await button("Search").click();
    await page.getByLabel("Search project").fill("lantern");
    await page
      .getByRole("button", { name: /The last lantern/ })
      .first()
      .waitFor();
    await shot("search");
    await button("More").click();
    await shot("more");
    await button("Versions").click();
    await button("Save a copy of this scene").click();
    await page.getByRole("button", { name: /^Snapshot/ }).click();
    await expect(page.getByRole("button", { name: "Restore this snapshot" })).toBeVisible();
    await button("More").click();
    await button("Settings").click();
    await expect(page.getByRole("heading", { name: "Backups" })).toHaveCount(0);
    await button("← More").click();
    await button("Book").click();
    await button("New scene").click();
    await expect(page.getByLabel("Scene title")).toHaveValue("New scene");
    await editor.fill("A second page, written on the phone.");
    // Leaving the page at once must not lose what was just typed.
    await button("Book").click();
    await button("The last lantern").click();
    await expect(editor).toContainText("Footsteps.");
    await button("Book").click();
    await button("New scene").first().click();
    await expect(editor).toHaveText("A second page, written on the phone.");
    await button("Book").click();
    await button("The last lantern").click();
    await button("More").click();
    await button("Switch project").click();
    await button("Lantern Street").click();
    await expect(editor).toContainText("Footsteps.");
    // Nothing may scroll sideways on a phone.
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide).toBeLessThanOrEqual(0);
    expect(leaked).toEqual([]);
  });
}

test("a phone starts a script and shows its parts", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Script", { exact: true }).click();
  if (process.env.SHOT)
    await page.screenshot({ path: `${process.env.SHOT}/types-phone-welcome.png` });
  await page.getByRole("button", { name: "New project" }).click();
  await page.locator(".manuscript").click();
  await page.keyboard.type("INT. A - DAY");
  await expect(page.locator(".script-heading")).toBeVisible();
  await expect(page.getByRole("button", { name: "Scene heading" })).toBeVisible();
  if (process.env.SHOT)
    await page.screenshot({ path: `${process.env.SHOT}/types-phone-script.png` });
});
