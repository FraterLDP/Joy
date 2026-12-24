import { expect, test, type Page } from "@playwright/test";

const shot = process.env.SHOT;

function putInDrive(page: Page, id: string, name: string, text: string, changed: string) {
  return page.evaluate(
    (file) => {
      const joy = window as unknown as {
        __joyTest: { drivePaper(id: string, name: string, text: string, changed: string): void };
      };
      joy.__joyTest.drivePaper(file.id, file.name, file.text, file.changed);
    },
    { id, name, text, changed },
  );
}

test("documents come from Google Drive, and stay up to date without losing words", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByRole("button", { name: "Library", exact: false }).first().click();
  await page.getByRole("button", { name: "Add from Google Drive" }).click();
  await expect(page.getByText("No files were chosen.")).toBeVisible();

  await putInDrive(page, "tides", "Tide tables.md", "High at noon.", "2026-12-01T10:00:00Z");
  await putInDrive(page, "lamps", "Lamp keeping.md", "Oil only.", "2026-12-01T10:00:00Z");
  await page.getByRole("button", { name: "Add from Google Drive" }).click();
  await expect(page.getByText("Added 2 documents from Google Drive.")).toBeVisible();
  const text = page.getByLabel("Document content");
  await page.locator(".library-row", { hasText: "Tide tables" }).click();
  await expect(text).toHaveValue("High at noon.");
  if (shot) await page.screenshot({ path: `${shot}/library-drive.png` });

  await putInDrive(page, "tides", "Tide tables.md", "High at one.", "2026-12-02T10:00:00Z");
  await page.getByRole("button", { name: "Check Google Drive now" }).click();
  await expect(text).toHaveValue("High at one.");

  await text.fill("High at one, by the harbor clock.");
  await putInDrive(page, "tides", "Tide tables.md", "High at two.", "2026-12-03T10:00:00Z");
  await page.getByRole("button", { name: "Check Google Drive now" }).click();
  await expect(page.getByText("you changed it here too")).toBeVisible();
  await expect(text).toHaveValue("High at one, by the harbor clock.");
  if (shot) await page.screenshot({ path: `${shot}/library-drive-choice.png` });
  await page.getByRole("button", { name: "Use the Drive version" }).click();
  await expect(text).toHaveValue("High at two.");
  await page.locator(".library-row", { hasText: "my changes" }).click();
  await expect(text).toHaveValue("High at one, by the harbor clock.");
});
