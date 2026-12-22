import { expect, test } from "@playwright/test";
import JSZip from "jszip";
import { scrivenerFiles } from "../src/data/fixtures/scrivener";

test("brings a Scrivener project in with its scenes, notes, research, and people", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Import a manuscript" }).click();
  const zip = new JSZip();
  for (const [path, text] of Object.entries(scrivenerFiles)) zip.file(path, text);
  await page.getByLabel("Choose a manuscript").setInputFiles({
    name: "Lantern.scriv.zip",
    mimeType: "application/zip",
    buffer: await zip.generateAsync({ type: "nodebuffer" }),
  });
  await expect(page.getByRole("status")).toContainText("Found 3 chapters. 4 scenes");
  await expect(
    page.getByText(/1 research page for the Library, 1 character for World/),
  ).toBeVisible();
  await expect(page.getByText(/Joy cannot hold these files.*Map of the valley/)).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/scriv.png` });
  await page.getByRole("button", { name: "Import and open" }).click();

  const binder = page.locator(".binder-tree");
  await expect(binder.getByText("Hay & Dust")).toBeVisible();
  await expect(binder.getByText("Part One: The Barn")).toBeVisible();
  await expect(page.getByLabel("Manuscript")).toContainText("a café by the well.");
  await expect(page.locator(".note-anchor")).toHaveText("the well");
  await expect(page.getByLabel("Scene synopsis")).toHaveValue("They reach the fort.");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/scriv2.png` });
  await page
    .getByRole("button", { name: /^World/ })
    .first()
    .click();
  await expect(page.getByText("Ada Wren").first()).toBeVisible();
  await page
    .getByRole("button", { name: /^Library/ })
    .first()
    .click();
  await page.getByText("Well depths").first().click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/scriv3.png` });
});
