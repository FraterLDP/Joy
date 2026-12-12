import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const leaked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return;
    leaked.push(url.href);
  });
  (page as unknown as { __leaked?: string[] }).__leaked = leaked;
});

test.afterEach(async ({ page }) => {
  const leaked = (page as unknown as { __leaked?: string[] }).__leaked ?? [];
  expect(leaked, "classic desk made a network call").toEqual([]);
});

async function skipWizard(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
}

// Snapshots, focus choices, and new entries now sit behind a button in the top bar.
async function openMenu(page: Page, name: "Versions" | "Focus" | "New entry") {
  await page.getByRole("button", { name, exact: true }).click();
}

async function openDesk(page: Page) {
  await skipWizard(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
}

test("first-run wizard can start blank or skip the AI choice", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.removeItem("joy-wizard");
    localStorage.removeItem("joy-ai-choice");
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start blank" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import" })).toBeVisible();
  await page.getByRole("button", { name: "Start blank" }).click();
  await expect(page.getByText("Nothing connects now.")).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("button", { name: "Start a project" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("joy-ai-choice"))).toBe("skip");
});

test("settings lists connector suggestions before any are accepted", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Suggestions" })).toBeVisible();
  await expect(page.getByText("No suggestions waiting.")).toBeVisible();
});

test("a scene snapshot stays until the writer removes it", async ({ page }) => {
  await openDesk(page);
  await openMenu(page, "Versions");
  await page.getByRole("button", { name: "Snapshot scene" }).click();
  await expect(page.getByRole("button", { name: /Snapshot ·/ })).toBeVisible();
  await page.getByRole("button", { name: /Snapshot ·/ }).click();
  await expect(page.getByRole("heading", { name: "Snapshot" })).toBeVisible();
  await page.getByRole("button", { name: "Back to the page" }).click();
  await openMenu(page, "Versions");
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: /Snapshot ·/ })).toHaveCount(0);
});

test("creates a project, autosaves a scene, and keeps the words", async ({ page }) => {
  await openDesk(page);
  const pageBox = page.getByLabel("Manuscript");
  await pageBox.click();
  await page.keyboard.insertText("The harbor was quiet.");
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(pageBox).toContainText("The harbor was quiet.");
});

test("adds a canon entry, a map pin, a timeline event, and a beat sheet", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "World", exact: true }).click();
  await openMenu(page, "New entry");
  await page.getByRole("button", { name: "Character", exact: true }).click();
  const name = page.getByLabel("Entry name");
  await name.fill("Ada Voss");
  await name.blur();
  await expect(page.getByRole("button", { name: /Ada Voss/ })).toBeVisible();

  await page.getByRole("button", { name: "Maps" }).click();
  await page.getByRole("button", { name: "New map" }).click();
  await page.getByRole("button", { name: "Add pin" }).click();
  await page.locator(".leaflet-container").click({ position: { x: 120, y: 80 } });
  await expect(page.getByLabel("Pin label")).toBeVisible();

  await page.getByRole("button", { name: "Timelines" }).click();
  await page.getByRole("button", { name: "New timeline" }).click();
  await page.getByRole("button", { name: "Add event" }).click();
  const event = page.getByLabel("Event title").first();
  await event.fill("The lamp is lit");
  await event.blur();
  await expect(page.getByText("The lamp is lit")).toBeVisible();

  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await page.getByLabel("Beat template").selectOption({ label: "Three act" });
  await expect(page.getByText("The world as it stands")).toBeVisible();
});

test("a beat sheet lands on the plot line that is chosen", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await page.getByRole("button", { name: "Add a plot line" }).click();
  await page.getByRole("button", { name: "Rename plot line Plot line" }).click();
  const name = page.getByLabel("Plot line name");
  await name.fill("Harbor");
  await name.press("Enter");
  await page.getByLabel("Plot line for the beat sheet").selectOption("Harbor");
  await page.getByLabel("Beat template").selectOption({ label: "Three act" });
  const harborRow = page.locator(".board-row").filter({
    has: page.getByRole("button", { name: "Rename plot line Harbor" }),
  });
  const mainRow = page.locator(".board-row").filter({
    has: page.getByRole("button", { name: "Rename plot line Main" }),
  });
  await expect(harborRow.getByText("The world as it stands")).toBeVisible();
  await expect(mainRow.getByText("The world as it stands")).toHaveCount(0);
});

test("plot board adds, edits and deletes cards, and renames and deletes plot lines", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await expect(page.getByText(/Click \+ in any square to add a card/)).toBeVisible();

  await page.getByRole("button", { name: "Add a card to Main, Chapter 1" }).click();
  const editor = page.getByRole("form", { name: "Plot card" });
  const title = editor.getByLabel("Title");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("New card");
  await title.fill("The lamp");
  await expect(page.getByRole("button", { name: /The lamp/ })).toBeVisible();
  await expect(page.getByText(/Click \+ in any square to add a card/)).toHaveCount(0);

  await page.getByRole("button", { name: "Add a plot line" }).click();
  await page.getByRole("button", { name: "Rename plot line Plot line" }).click();
  const name = page.getByLabel("Plot line name");
  await name.fill("Harbor");
  await name.press("Enter");
  await expect(page.getByRole("button", { name: "Rename plot line Harbor" })).toBeVisible();

  await page.getByRole("button", { name: "Add a card to Harbor, Unplaced" }).click();
  await editor.getByLabel("Title").fill("Night watch");
  await editor.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Plot line options for Harbor" }).click();
  await page.getByRole("button", { name: "Color #3d5a73" }).click();
  await page.getByRole("button", { name: "Delete plot line" }).click();
  await expect(page.getByText(/Its 1 card moves to Main/)).toBeVisible();
  await page.getByRole("button", { name: "Delete plot line" }).click();
  await expect(page.getByRole("button", { name: "Rename plot line Harbor" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Night watch/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Plot line options for Main" })).toBeVisible();

  await page.getByRole("button", { name: /The lamp/ }).click();
  await editor.getByRole("button", { name: "Delete card" }).click();
  await editor.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("button", { name: /The lamp/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Draft cards from chapters" })).toHaveCount(0);
});

test("continuity warning hides the suggestion and proactive shows it", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Harbour kept the light.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "World", exact: true }).click();
  await openMenu(page, "New entry");
  await page.getByRole("button", { name: "Place", exact: true }).click();
  const name = page.getByLabel("Entry name");
  await name.fill("Harbor");
  await name.blur();
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  // Continuity now lives in the right margin and opens by itself when there is a flag.
  await expect(page.getByText("Continuity", { exact: true })).toBeVisible();
  await expect(page.getByText(/Harbour in Scene 1 is one letter from Harbor/)).toBeVisible();
  await expect(page.getByText("Add the other spelling as an alias")).toHaveCount(0);
  await page.getByLabel("Continuity mode").selectOption("proactive");
  await expect(page.getByText("Add the other spelling as an alias")).toBeVisible();
});

test("imports a markdown file and a docx file", async ({ page }) => {
  await openDesk(page);
  // Import now lives in Settings.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const input = page.getByLabel("Import a file");
  await input.setInputFiles({
    name: "sample.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Chapter 1\n\nAda Voss said nothing. Ada Voss waited.\n"),
  });
  await expect(page.getByText("Found 1 chapters.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Accept" }).first()).toBeVisible();

  const docx = await Packer.toBuffer(
    new Document({
      sections: [
        {
          children: [
            new Paragraph({ text: "Chapter 2", heading: HeadingLevel.HEADING_1 }),
            new Paragraph("Bram said the road was closed. Bram said it again."),
          ],
        },
      ],
    }),
  );
  await input.setInputFiles({
    name: "sample.docx",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: docx,
  });
  await expect(page.getByText(/Found \d+ chapters\./)).toBeVisible();
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
});

test("imports into a new book with front matter and a chosen entry type", async ({ page }) => {
  await openDesk(page);
  // A new project names its first book on its own, not after the series.
  await expect(page.locator(".binder-tree").getByTitle("Book 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Nemeton.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      [
        "NEMETON",
        "Copyright 2026.",
        "**Prologue**",
        "Brigid said the grove was old. Brigid said it twice.",
        "Chapter Forty-Seven",
        "If you stay, we eat. What now? There was rain.",
      ].join("\n\n"),
    ),
  });
  await expect(page.getByText("Found 2 chapters.")).toBeVisible();
  const front = page.getByRole("checkbox", { name: /Front matter/ });
  await expect(front).toBeChecked();
  await front.uncheck();
  await expect(
    page.locator(".import-panel li").filter({ hasText: /^Chapter Forty-Seven \d+ words$/ }),
  ).toBeVisible();
  await expect(page.locator(".import-panel li").filter({ hasText: /^Prologue/ })).toBeVisible();
  for (const word of ["You", "If", "What", "There", "We"]) {
    await expect(page.getByRole("strong").filter({ hasText: new RegExp(`^${word}$`) })).toHaveCount(
      0,
    );
  }

  await page.getByLabel("Add to book").selectOption({ label: "New book" });
  await expect(page.getByLabel("New book title")).toHaveValue("Nemeton");
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await expect(page.getByLabel("Add to book")).toHaveCount(0);

  await page.getByLabel("Entry type for Brigid").selectOption("deity");
  await page.getByRole("button", { name: "Accept" }).first().click();
  await expect(page.getByRole("strong").filter({ hasText: /^Brigid$/ })).toHaveCount(0);
});

test("focus mode ends on the button, words, pages, and a timer", async ({ page }) => {
  await openDesk(page);

  await openMenu(page, "Focus");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByRole("button", { name: "End focus" }).click();
  await expect(page.getByRole("dialog")).toContainText("words this sitting");
  await page.getByRole("button", { name: "Keep writing" }).click();

  await openMenu(page, "Focus");
  await page.getByLabel("End focus by").selectOption("words");
  await page.getByLabel("Focus target").fill("1");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Hello");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep writing" }).click();

  await openMenu(page, "Focus");
  await page.getByLabel("End focus by").selectOption("pages");
  await page.getByLabel("Focus target").fill("1");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText(`\n${"word ".repeat(250)}`);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep writing" }).click();
});

test("a long scene still accepts a keystroke and saves", async ({ page }) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  const pasteStarted = Date.now();
  await page.keyboard.insertText(`${"stone ".repeat(120_000)}`);
  const pasteMs = Date.now() - pasteStarted;
  const typeStarted = Date.now();
  await page.keyboard.type("Ada");
  const typeMs = Date.now() - typeStarted;
  const saveStarted = Date.now();
  await expect(page.getByText("Saved")).toBeVisible();
  const saveMs = Date.now() - saveStarted;
  console.log(`stress paste ${pasteMs} ms, keystrokes ${typeMs} ms, save ${saveMs} ms`);
  expect(typeMs).toBeLessThan(800);
  expect(saveMs).toBeLessThan(2_000);
});

test("a one-minute focus timer ends without waiting a minute", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-05T18:00:00Z") });
  await openDesk(page);
  await openMenu(page, "Focus");
  await page.getByLabel("End focus by").selectOption("timer");
  await page.getByLabel("Focus target").fill("1");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.clock.fastForward(60_000);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep writing" }).click();
});

test("Classic rescans an existing manuscript and restores a rejected canon name", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText(
    "At dawn, Caelen crossed the courtyard. By noon, Caelen had returned.",
  );
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "Fill from book", exact: true }).click();
  await expect(page.getByRole("button", { name: "Fill cards with AI" })).toHaveCount(0);
  await page.getByRole("button", { name: "Scan chapters for names" }).click();
  const proposals = page.getByRole("region", { name: "Proposed cards" });
  await expect(proposals).toContainText("Caelen");
  await proposals.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(proposals).toHaveCount(0);
  await page.getByText(/Set-aside names/).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Scan chapters for names" }).click();
  await expect(proposals).toContainText("Caelen");
  await proposals.getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByRole("button", { name: "Wiki", exact: true }).click();
  await expect(page.getByRole("button", { name: /Caelen/ })).toBeVisible();
});

test("Classic Library stores guides offline, indexes search as Library, and confirms delete", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByLabel("Add library files").setInputFiles({
    name: "Harbor Style Sheet.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("Keep maritime terms authentic and avoid anachronisms.\n"),
  });
  await expect(page.getByLabel("Document title")).toHaveValue("Harbor Style Sheet");
  await page.getByLabel("Add tag").fill("style");
  await page.getByRole("button", { name: "Add tag" }).click();

  await page.getByRole("button", { name: "New note" }).click();
  await page.getByLabel("Note title").fill("Tide Tables");
  await page.getByLabel("Note content").fill("High water reaches the jetty at dusk.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByLabel("Document title")).toHaveValue("Tide Tables");

  await page.getByLabel("Search", { exact: true }).fill("anachronisms");
  const hit = page.locator(".search-hits button").filter({ hasText: "Harbor Style Sheet" });
  await expect(hit).toBeVisible();
  await expect(hit).toContainText("Library");
  await hit.click();
  await expect(page.getByLabel("Document title")).toHaveValue("Harbor Style Sheet");

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(/Delete “Harbor Style Sheet”/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByRole("button", { name: /Harbor Style Sheet/ })).toHaveCount(0);
});
