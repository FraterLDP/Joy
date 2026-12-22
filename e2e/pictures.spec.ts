import { expect, test } from "@playwright/test";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test("a picture stays in the scene, and the pages that sell the book are kept", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await page.getByRole("button", { name: "View", exact: true }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Add a picture…" }).click(),
  ]);
  await chooser.setFiles({ name: "My map.png", mimeType: "image/png", buffer: png });
  const alt = page.getByLabel("What the picture shows");
  await alt.fill("A map of the harbor");
  await alt.press("Enter");
  const body = () =>
    page.evaluate(() => {
      const joy = (
        window as unknown as {
          __joyTest: { nodes: () => { id: string; kind: string }[]; body: (id: string) => string };
        }
      ).__joyTest;
      return joy.body(joy.nodes().find((node) => node.kind === "scene")!.id);
    });
  await expect
    .poll(body)
    .toMatch(/^The harbor was quiet\.\n\n!\[A map of the harbor\]\(assets\/My-map-\w+\.png\)$/);
  await expect(page.getByText(/· Saved$/)).toBeVisible();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: /Sell the book/ }).click();
  await page.getByLabel("Blurb", { exact: true }).fill("A quiet harbor. A boat nobody saw.");
  await page.getByRole("button", { name: "Query letter" }).click();
  await page.getByRole("button", { name: "Start the letter" }).click();
  await expect(page.getByRole("textbox", { name: "Query letter" })).toHaveValue(
    /A boat nobody saw[^]*BOOK 1 is a/,
  );
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/pitch.png` });
  await page.getByRole("button", { name: "Back to Publish" }).click();

  await page.locator(".nav-item").filter({ hasText: "Write" }).click();
  await expect(page.getByRole("img", { name: "A map of the harbor" })).toBeVisible();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/picture.png` });
});
