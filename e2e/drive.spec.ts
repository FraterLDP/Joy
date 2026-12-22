import { expect, test } from "@playwright/test";

test("Google Drive is off until it is connected, and then a project can be opened from it", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByLabel("Project name").fill("Lantern Street");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Import and backup" }).click();
  const drive = page.locator("#drive");
  await expect(drive.getByRole("switch")).toHaveCount(0);
  await drive.getByRole("button", { name: "Connect Google Drive" }).click();
  await expect(drive).toContainText("Off. This project is only on this device.");
  await drive.getByRole("switch", { name: "Sync this project" }).click();
  await expect(drive).toContainText("Synced just now.");
  await expect(drive.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "phone-screens/drive.png" });
  await page.getByRole("button", { name: "This project" }).click();
  await page.getByRole("button", { name: "Close project" }).click();
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await page.locator(".from-drive").getByRole("button", { name: "Lantern Street" }).click();
  await expect(page.getByLabel("Manuscript")).toBeVisible();
});
