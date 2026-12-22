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
  await page.getByRole("button", { name: "This project", exact: true }).click();
  await page.getByRole("button", { name: "Close project" }).click();
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await page.locator(".from-drive").getByRole("button", { name: "Lantern Street" }).click();
  await expect(page.getByLabel("Manuscript")).toBeVisible();
});

const shot = process.env.SHOT;

test("a project is encrypted in Google Drive, and opens again only with its passphrase or code", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByLabel("Project name").fill("Lantern Street");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Import and backup" }).click();
  const drive = page.locator("#drive");
  await drive.getByRole("button", { name: "Connect Google Drive" }).click();
  await drive.getByRole("button", { name: "Sync it encrypted…" }).click();

  const first = drive.getByLabel("New passphrase", { exact: true });
  const second = drive.getByLabel("The same passphrase again", { exact: true });
  await expect(first).toHaveAttribute("type", "password");
  await first.fill("short");
  await drive.getByRole("button", { name: "Encrypt and sync" }).click();
  await expect(drive.getByRole("alert")).toContainText("at least 12 characters");
  await first.fill("copper lantern quiet river");
  await second.fill("copper lantern quiet");
  await drive.getByRole("button", { name: "Encrypt and sync" }).click();
  await expect(drive.getByRole("alert")).toContainText("not the same");
  await second.fill("copper lantern quiet river");
  if (shot) await drive.screenshot({ path: `${shot}/lock-form.png` });
  await drive.getByRole("button", { name: "Encrypt and sync" }).click();

  const code = (await drive.locator(".recovery-code").textContent()) ?? "";
  expect(code).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  await expect(drive).toContainText("Synced just now.");
  if (shot) await drive.screenshot({ path: `${shot}/lock-code.png` });
  await drive.getByRole("button", { name: "I have written it down" }).click();
  await expect(drive).toContainText("Encrypted. Only your passphrase or recovery code");
  await expect(drive.locator(".recovery-code")).toHaveCount(0);
  if (shot) await drive.screenshot({ path: `${shot}/lock-on.png` });

  // Turned off and on again, as on another device: the passphrase is asked for.
  await drive.getByRole("switch", { name: "Sync this project" }).click();
  await expect(drive).toContainText("Off. This project is only on this device.");
  await drive.getByRole("switch", { name: "Sync this project" }).click();
  const secret = drive.getByLabel("Passphrase or recovery code", { exact: true });
  await secret.fill("a wrong passphrase");
  await drive.getByRole("button", { name: "Unlock and sync" }).click();
  await expect(drive.getByRole("alert")).toContainText("not the passphrase or the recovery code");
  await secret.fill(code);
  await drive.getByRole("button", { name: "Unlock and sync" }).click();
  await expect(drive).toContainText("Synced just now.");

  await page.getByRole("button", { name: "This project", exact: true }).click();
  await page.getByRole("button", { name: "Close project" }).click();
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  const from = page.locator(".from-drive");
  await from.getByRole("button", { name: "Encrypted project 4F2A" }).click();
  await from.getByLabel(/^Passphrase or recovery code/).fill("copper lantern quiet river");
  if (shot) await page.screenshot({ path: `${shot}/lock-open.png` });
  await from.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toBeVisible();

  await page.getByRole("dialog").getByRole("button").first().click();
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Import and backup" }).click();
  await drive.getByRole("button", { name: "Stop encrypting…" }).click();
  await drive.getByRole("button", { name: "Stop encrypting", exact: true }).click();
  await expect(drive.getByRole("button", { name: "Encrypt this project…" })).toBeVisible();
});
