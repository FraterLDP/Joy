import { expect, test, type Page } from "@playwright/test";

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
}

const draftOne = [
  "# Chapter One: Dust",
  "The wagon broke an axle crossing the dry creek bed.",
  "# Chapter Two: The Fort",
  "At the fort the colonel refused to see them until morning.",
  "They slept by the gate.",
  "# Chapter Three: The Ridge",
  "Smoke rose from the ridge where nobody should have been.",
].join("\n\n");

const draftTwo = [
  "# Chapter One: Dust",
  "The wagon broke an axle crossing the dry creek bed.",
  "# Chapter Two: The Fort",
  "At the fort the colonel refused to see them until dawn.",
  "They slept by the gate.",
  "# Chapter Four: The Storm",
  "A storm came over the hills and they sheltered in a cave.",
  "# Cut pages",
  "# Chapter Five",
  "# The Long Way Down",
  "They came down by the river path.",
].join("\n\n");

test("imports a new version over a book and reconciles it chapter by chapter", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Draft 1.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(draftOne),
  });
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await page.getByRole("button", { name: "Composition", exact: true }).click();

  // Right-clicking the book opens its actions, with the new import among them.
  const binder = page.locator(".binder-tree");
  await binder.getByTitle("Book 1", { exact: true }).click({ button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import new version…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "Draft 2.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(draftTwo),
  });

  const review = page.getByRole("region", { name: "Review the new version" });
  await expect(review.getByRole("heading", { name: "New version of Book 1" })).toBeVisible();
  const row = (title: string) => review.locator(".version-chapter").filter({ hasText: title });
  await expect(row("Chapter One: Dust")).toContainText("Unchanged");
  await expect(row("Chapter Two: The Fort")).toContainText("Changed");
  await expect(row("Chapter Four: The Storm")).toContainText("New");
  await expect(row("Chapter Three: The Ridge")).toContainText("Not in the new file");
  await expect(
    review.getByRole("checkbox", { name: "Move to trash Chapter Three: The Ridge" }),
  ).not.toBeChecked();

  // A number on one line and a name on the next is one chapter, and a bare heading is left out.
  await expect(row("Chapter Five: The Long Way Down")).toContainText("New · 7 words");
  await expect(row("Cut pages")).toContainText("A heading with no text under it");
  await expect(review.getByRole("checkbox", { name: "Add Cut pages" })).not.toBeChecked();

  await row("Chapter Two: The Fort").getByText("Show changes").click();
  await expect(row("Chapter Two: The Fort").locator(".diff-add")).toHaveText("dawn");
  await expect(row("Chapter Two: The Fort").locator(".diff-del")).toHaveText("morning");

  await review.getByRole("button", { name: "Apply 3 changes" }).click();
  await expect(review.getByRole("status")).toContainText("Updated 1 chapter, added 2 chapters");
  await review.getByRole("button", { name: "Back to the page" }).click();

  // The new chapter sits where the file put it: after Chapter Two, before the kept Chapter Three.
  const titles = await binder.locator(".tree-row.kind-chapter .label").allTextContents();
  const two = titles.indexOf("Chapter Two: The Fort");
  expect(titles.slice(two, two + 4)).toEqual([
    "Chapter Two: The Fort",
    "Chapter Four: The Storm",
    "Chapter Five: The Long Way Down",
    "Chapter Three: The Ridge",
  ]);

  // The scene has the new text, and its old text is a snapshot.
  await binder.locator(".tree-row.kind-scene .label").nth(1).click();
  await expect(page.getByLabel("Manuscript")).toContainText("until dawn");
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await page.getByRole("button", { name: /Before Draft 2\.md/ }).click();
  await expect(page.locator(".compare-columns")).toContainText("until morning");
});

test("imports a new version of one chapter across its scenes", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Alpha line.");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("Bravo line.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  const binder = page.locator(".binder-tree");
  await binder.getByTitle("Chapter 1", { exact: true }).click({ button: "right" });
  await page.getByRole("button", { name: "Add scene" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Charlie line.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();

  await page.getByLabel("Import new version of Chapter 1").setInputFiles({
    name: "Chapter 1 revised.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("Alpha line.\n\nBravo line, sharpened.\n\nCharlie line.\n\nDelta line."),
  });
  const review = page.getByRole("region", { name: "Review the new version" });
  await expect(review.locator(".version-chapter")).toContainText("2 of 2 scenes");
  await review.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(review.getByRole("status")).toContainText("Updated 1 chapter");
  await review.getByRole("button", { name: "Back to the page" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Charlie line.");
  await expect(page.getByLabel("Manuscript")).toContainText("Delta line.");
  await expect(page.getByLabel("Manuscript")).not.toContainText("Bravo");
  await binder.locator(".tree-row.kind-scene .label").first().click();
  await expect(page.getByLabel("Manuscript")).toContainText("Bravo line, sharpened.");
});

test("a new version puts the book's chapters in its order", async ({ page }) => {
  await openDesk(page);
  const parts = draftOne.split("\n\n# ").map((part) => `# ${part.replace(/^# /, "")}`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Draft 1.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(draftOne),
  });
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await page.getByRole("button", { name: "Composition", exact: true }).click();

  await page.getByLabel("Import new version of Book 1").setInputFiles({
    name: "Draft 2.md",
    mimeType: "text/markdown",
    buffer: Buffer.from([parts[2], parts[0], parts[1]].join("\n\n")),
  });
  const review = page.getByRole("region", { name: "Review the new version" });
  await expect(review.getByLabel("Put the chapters in the new file's order")).toBeChecked();
  await review.getByRole("button", { name: "Apply the new order" }).click();
  await expect(review.getByRole("status")).toContainText("Put the chapters in the file's order.");
  const titles = await page.locator(".tree-row.kind-chapter .label").allTextContents();
  expect(titles.filter((title) => / (One|Two|Three): /.test(title))).toEqual([
    "Chapter Three: The Ridge",
    "Chapter One: Dust",
    "Chapter Two: The Fort",
  ]);
});
