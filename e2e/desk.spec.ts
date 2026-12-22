import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import { expect, test, type Locator, type Page } from "@playwright/test";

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
async function openMenu(page: Page, name: "Versions" | "Focus" | "New entry" | "View") {
  await page.getByRole("button", { name, exact: true }).click();
}

async function openDesk(page: Page) {
  await skipWizard(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
}

async function publish(page: Page) {
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("heading", { name: "What is it for?" })).toBeVisible();
}

async function firstRun(page: Page) {
  await page.addInitScript(() => localStorage.removeItem("joy-wizard"));
  await page.goto("/");
}

test("first run starts blank without asking about AI", async ({ page }) => {
  await firstRun(page);
  await expect(page.getByRole("button", { name: "Import a manuscript" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open a Joy project" })).toBeVisible();
  await expect(page.getByText(/\bAI\b|Vault|Connected/)).toHaveCount(0);
  await page.getByRole("button", { name: "Start blank" }).click();
  await page.getByRole("button", { name: "Start a project" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Scene 1");
});

const NOVEL = [
  "THE SALT ROAD\n\nCopyright 2026.",
  ...Array.from(
    { length: 14 },
    (_, index) =>
      `# Chapter ${index + 1}\n\nMaeve said nothing. You're late. You're always late. You're never sorry. ` +
      "They waited. They slept. They woke. Maeve left. Maeve came back.\n\n* * *\n\nThe tide turned.",
  ),
].join("\n\n");

async function importNovel(page: Page) {
  await firstRun(page);
  await page.getByRole("button", { name: "Import a manuscript" }).click();
  await page.getByLabel("Choose a manuscript").setInputFiles({
    name: "The Salt Road.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(NOVEL),
  });
  await expect(page.getByText(/Found 14 chapters\. 28 scenes/)).toBeVisible();
  await page.getByRole("button", { name: "Import and open" }).click();
}

test("first run imports a manuscript and opens it at chapter one", async ({ page }) => {
  await importNovel(page);
  const crumbs = page.getByRole("list", { name: "Where you are" });
  await expect(crumbs).toContainText("The Salt Road");
  await expect(crumbs).toContainText("Chapter 1");
  await expect(page.getByLabel("Manuscript")).toContainText("Maeve said nothing.");
  await expect(page.getByText("Scene 1 of 2")).toBeVisible();
  // The empty starter chapter became the imported one, and the breaks became scenes.
  const binder = page.locator(".binder-tree");
  await expect(binder.getByTitle("Chapter 1", { exact: true })).toHaveCount(1);
  await expect(binder.locator(".kind-chapter")).toHaveCount(15);
  await expect(page.getByLabel("Manuscript")).not.toContainText("The tide turned.");
  // Names wait in World, and none of them is an ordinary word.
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "Fill from book" }).click();
  const found = page.getByRole("region", { name: "Proposed cards" });
  await expect(found).toContainText("Maeve");
  await expect(found.getByText(/^(You're|They|The)$/)).toHaveCount(0);
});

test("a long binder scrolls inside the window and never moves the desk", async ({ page }) => {
  await importNovel(page);
  await expect(page.getByLabel("Scene title")).toBeVisible();
  for (const [x, y] of [
    [700, 20],
    [100, 500],
  ] as const) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 6000);
  }
  await expect
    .poll(() => page.locator(".sidebar-scroll").evaluate((list) => list.scrollTop))
    .toBeGreaterThan(100);
  const moved = await page.evaluate(() => [
    window.scrollY,
    document.documentElement.scrollHeight - window.innerHeight,
    document.querySelector(".app-shell")?.scrollTop,
  ]);
  expect(moved).toEqual([0, 0, 0]);
});

test("the end of a focus sitting adds only the names the writer ticks", async ({ page }) => {
  await importNovel(page);
  await openMenu(page, "Focus");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByRole("button", { name: "End focus" }).click();
  const report = page.getByRole("dialog");
  await expect(report.getByRole("checkbox")).toHaveCount(1);
  await expect(report.getByRole("button", { name: "Add cards" })).toBeDisabled();
  await report.getByRole("checkbox", { name: "Maeve" }).check();
  await report.getByRole("button", { name: "Add 1 card" }).click();
  await expect(page.getByRole("button", { name: "World", exact: true })).toContainText("1");
});

test("the edition without AI never mentions it", async ({ page }) => {
  await openDesk(page);
  await expect(page.getByRole("button", { name: "Brainstorm" })).toHaveCount(0);
  for (const desk of ["Composition", "Blank Slate", "Plot", "World", "Publish", "Settings"]) {
    await page.getByRole("button", { name: desk, exact: true }).click();
    await expect(page.locator("body"), desk).not.toContainText(/\bAI\b|Claude|Brainstorm/);
  }
  for (const group of ["Writing", "This project", "Desks", "Import and backup", "Help"]) {
    await page.getByRole("button", { name: group, exact: true }).click();
    await expect(page.locator("body"), group).not.toContainText(/\bAI\b|Claude|Brainstorm/);
  }
});

test("Publish draws the first pages, keeps its choices, and exports", async ({ page }) => {
  await importNovel(page);
  await publish(page);
  await expect(page.getByRole("img", { name: "Preview of page 1" })).toBeVisible();
  await page.getByRole("button", { name: /Print a paperback/ }).click();
  await expect(page.getByLabel("Page size")).toHaveValue("6x9");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("img", { name: "Preview of page 2" })).toBeVisible();
  await page.getByRole("button", { name: /Publish an ebook/ }).click();
  await page.getByRole("button", { name: "Export EPUB" }).click();
  await expect(page.getByText("Saved the EPUB file.")).toBeVisible();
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

test("closes the project and still has the sentence when it is opened again", async ({ page }) => {
  await openDesk(page);
  const pageBox = page.getByLabel("Manuscript");
  await pageBox.click();
  await page.keyboard.insertText("The lamp stayed lit.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "This project", exact: true }).click();
  await page.getByRole("button", { name: "Close project" }).click();
  await expect(page.getByRole("heading", { name: "Joy" })).toBeVisible();
  await page.getByRole("button", { name: /Untitled novel/ }).click();
  await expect(page.getByRole("dialog")).toContainText("The lamp stayed lit.");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("The lamp stayed lit.");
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
  await beatSheet(page, "Three act");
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
  await beatSheet(page, "Three act", "Harbor");
  const harborRow = page.locator(".timeline-row").filter({
    has: page.getByRole("button", { name: "Rename plot line Harbor" }),
  });
  const mainRow = page.locator(".timeline-row").filter({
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
  await expect(page.getByText(/Each card is something that happens/)).toBeVisible();

  await page.getByRole("button", { name: "Add a card to Main, Chapter 1" }).click();
  const editor = page.getByRole("form", { name: "Plot card" });
  const title = editor.getByLabel("Title");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("New card");
  await title.fill("The lamp");
  await expect(page.getByRole("button", { name: /The lamp/ })).toBeVisible();
  await expect(page.getByText(/Each card is something that happens/)).toHaveCount(0);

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
  await page.getByRole("button", { name: "Blue" }).click();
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

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /The lamp/ })).toBeVisible();
});

async function beatSheet(page: Page, name: string, line?: string) {
  await page.getByRole("button", { name: "Beat sheets" }).click();
  if (line) await page.getByLabel("Add them to").selectOption(line);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

async function plotView(page: Page, name: string) {
  await page
    .getByRole("group", { name: "Plot view" })
    .getByRole("button", { name, exact: true })
    .click();
}

async function dragTo(page: Page, from: Locator, to: Locator, top = false) {
  await to.scrollIntoViewIfNeeded();
  const start = (await from.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + 12);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 12, start.y + 24, { steps: 3 });
  // The view scrolls by itself near an edge, so follow the target as a person would.
  for (let turn = 0; turn < 5; turn += 1) {
    const end = (await to.boundingBox())!;
    await page.mouse.move(end.x + end.width / 2, end.y + (top ? 10 : end.height - 8), { steps: 4 });
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  // For 50 ms after a drop the drag library clears any text selection, which would undo a fill.
  await page.waitForTimeout(80);
}

test("plot cards drag between chapters and columns, and every view agrees", async ({ page }) => {
  await page.setViewportSize({ width: 1720, height: 900 });
  await importNovel(page);
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await beatSheet(page, "Two people");
  const cell = (label: string) =>
    page
      .locator(".timeline-cell")
      .filter({ has: page.getByRole("button", { name: `Add a card to Main, ${label}` }) });
  const card = (name: RegExp) => page.locator("[data-card]").filter({ hasText: name });

  // Dropping on empty space moves the card there. Dropping on a card lands before it.
  await dragTo(page, card(/They notice/), cell("Chapter 2"));
  await expect(cell("Chapter 2")).toContainText("They notice");
  await dragTo(page, card(/They notice/), card(/They want different things/), true);
  await expect(cell("Chapter 4").locator("strong")).toHaveText([
    "They notice",
    "They want different things",
  ]);

  await plotView(page, "Outline");
  const four = page.getByRole("region", { name: "Chapter 4", exact: true });
  await expect(four.locator("strong")).toHaveText(["They notice", "They want different things"]);
  await four.getByRole("button", { name: /They notice/ }).click();
  await page.getByRole("button", { name: "Move later" }).click();
  await expect(four.locator("strong")).toHaveText(["They want different things", "They notice"]);
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await plotView(page, "Board");
  await page.getByLabel("Columns").selectOption({ label: "Columns by status" });
  const done = page.getByRole("region", { name: "Done", exact: true });
  await dragTo(page, card(/The break/), done.locator(".plot-column-body"));
  await expect(done).toContainText("The break");
  await page.getByLabel("Find cards").fill("notice");
  await expect(page.locator("[data-card]")).toHaveCount(1);
});

test("the mind map adds, connects and moves cards, and keeps them where they were put", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await plotView(page, "Mind map");
  const map = page.getByRole("region", { name: "Mind map" });
  const box = (await map.boundingBox())!;
  const bubble = (name: string) =>
    map.locator(".react-flow__node").filter({ hasText: name }).first();
  const title = page.getByRole("form", { name: "Plot card" }).getByLabel("Title");

  await page.mouse.dblclick(box.x + 180, box.y + 160);
  await expect(title).toBeFocused();
  await title.fill("The lamp goes out");
  await expect(bubble("The lamp goes out")).toBeVisible();

  // Pull the dot into empty space: a new card, already connected.
  await bubble("The lamp goes out").hover();
  const dot = (await bubble("The lamp goes out").locator(".map-pull").boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down();
  await page.mouse.move(dot.x + 60, dot.y + 120, { steps: 5 });
  await page.mouse.move(dot.x + 90, dot.y + 260, { steps: 5 });
  await page.mouse.up();
  await expect(title).toHaveValue("New card");
  await title.fill("Maeve rows out");
  await page.getByLabel("How it connects to The lamp goes out").fill("because");
  await expect(map.getByText("because")).toBeVisible();

  const before = (await bubble("Maeve rows out").boundingBox())!;
  await page.mouse.move(before.x + 40, before.y + 12);
  await page.mouse.down();
  await page.mouse.move(before.x + 100, before.y + 62, { steps: 6 });
  await page.mouse.up();
  const between = async () => {
    const a = (await bubble("The lamp goes out").boundingBox())!;
    const b = (await bubble("Maeve rows out").boundingBox())!;
    return [Math.round((b.x - a.x) / a.width / 0.1), Math.round((b.y - a.y) / a.width / 0.1)];
  };
  const placed = await between();

  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await expect(map.getByText("because")).toBeVisible();
  await expect.poll(between).toEqual(placed);
  await plotView(page, "Timeline");
  await expect(page.locator(".timeline-cell strong")).toHaveText([
    "The lamp goes out",
    "Maeve rows out",
  ]);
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
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
  const input = page.getByLabel("Import a file");
  await input.setInputFiles({
    name: "sample.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Chapter 1\n\nAda Voss said nothing. Ada Voss waited.\n"),
  });
  await expect(page.getByText(/Found 1 chapter\. 1 scene, /)).toBeVisible();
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
  await expect(page.getByText(/Found \d+ chapters?\./)).toBeVisible();
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await page.getByRole("button", { name: "Open the first page" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Bram said the road was closed.");
});

test("imports into a new book with front matter and a chosen entry type", async ({ page }) => {
  await openDesk(page);
  // A new project names its first book on its own, not after the series.
  await expect(page.locator(".binder-tree").getByTitle("Book 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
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
  await expect(page.getByText(/Found 2 chapters\./)).toBeVisible();
  const front = page.getByRole("checkbox", { name: /Front matter/ });
  await expect(front).toBeChecked();
  await front.uncheck();
  await expect(
    page
      .locator(".import-panel li")
      .filter({ hasText: /^Chapter Forty-Seven \d+ words · 1 scene$/ }),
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

  await page.getByRole("button", { name: "Move to trash", exact: true }).click();
  await expect(page.getByText(/Move “Harbor Style Sheet” to the trash/)).toBeVisible();
  await page.getByRole("button", { name: "Move to trash", exact: true }).click();
  await expect(page.getByRole("button", { name: /Harbor Style Sheet/ })).toHaveCount(0);
});

test("live proofreading flags spelling and punctuation, applies and undoes fixes, ignores fictional names, and works in Drafting focus", async ({
  page,
}) => {
  const shotDir = process.env.JOY_PROOFREAD_SCREENSHOTS;
  const captureShot = async (name: string) => {
    if (!shotDir) return;
    await page.screenshot({ path: `${shotDir}/${name}.png`, animations: "disabled" });
  };

  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  await page.keyboard.insertText(
    'Zyrathian will recieve the letter,quickly. "Wait..." she whispered; it cost 1,250 coins.',
  );

  // Spelling and punctuation underlines appear with distinct classes; ellipsis & numbers stay clean.
  const spellingFlags = page.locator(".proofread-spelling");
  const punctuationFlags = page.locator(".proofread-punctuation");
  await expect(spellingFlags.filter({ hasText: "Zyrathian" })).toBeVisible();
  await expect(spellingFlags.filter({ hasText: "recieve" })).toBeVisible();
  await expect(punctuationFlags).toHaveCount(1);
  await expect(page.locator(".proofread-punctuation", { hasText: /1,250/ })).toHaveCount(0);

  // Mouse click opens spelling suggestions; capture light & dark screenshots with underlines + popover.
  await spellingFlags.filter({ hasText: "recieve" }).click();
  const spellDialog = page.getByRole("dialog", { name: "Spelling suggestions" });
  await expect(spellDialog).toBeVisible();
  await expect(spellDialog.getByRole("button", { name: "receive", exact: true })).toBeVisible();

  await captureShot("proofread-light");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await captureShot("proofread-dark");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  // Apply spelling correction on click, verify flag clears, then undo normally with Ctrl+Z.
  await spellDialog.getByRole("button", { name: "receive", exact: true }).click();
  await expect(manuscript).toContainText("Zyrathian will receive the letter,quickly.");
  await expect(spellingFlags.filter({ hasText: "recieve" })).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(manuscript).toContainText("Zyrathian will recieve the letter,quickly.");
  await expect(spellingFlags.filter({ hasText: "recieve" })).toBeVisible();

  // Typing a fix directly clears the flag.
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("Zyrathian will receive the letter,quickly.");
  await expect(spellingFlags.filter({ hasText: "recieve" })).toHaveCount(0);

  // Ignore a fictional name via the suggestion popover and verify it stays ignored.
  await spellingFlags.filter({ hasText: "Zyrathian" }).click();
  await expect(spellDialog).toBeVisible();
  await spellDialog.getByRole("button", { name: /Ignore “Zyrathian”/ }).click();
  await expect(spellingFlags.filter({ hasText: "Zyrathian" })).toHaveCount(0);

  // Punctuation fix via keyboard shortcut Alt+., then undo.
  await manuscript.click();
  await page.keyboard.press("Home");
  await page.keyboard.press("Alt+.");
  const punctDialog = page.getByRole("dialog", { name: "Punctuation suggestion" });
  await expect(punctDialog).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(manuscript).toContainText("Zyrathian will receive the letter, quickly.");
  await expect(punctuationFlags).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(manuscript).toContainText("Zyrathian will receive the letter,quickly.");
  await expect(punctuationFlags).toHaveCount(1);

  // Existing manual Review punctuation still works.
  await page.getByText("Review punctuation", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Apply spacing change" })).toBeVisible();
  await page.getByText("Review punctuation", { exact: true }).click();

  // Works during a Drafting focus session, preserving bold formatting.
  await openMenu(page, "Focus");
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(page.getByRole("region", { name: "Focus" })).toContainText("Drafting");
  await manuscript.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Control+b");
  await page.keyboard.insertText("recieve");
  await page.keyboard.press("Control+b");
  await page.keyboard.insertText(" Zyrathian,now.");
  await expect(spellingFlags.filter({ hasText: "recieve" })).toBeVisible();
  await expect(spellingFlags.filter({ hasText: "Zyrathian" })).toHaveCount(0);
  await expect(punctuationFlags).toHaveCount(1);
  await spellingFlags.filter({ hasText: "recieve" }).click();
  await spellDialog.getByRole("button", { name: "receive", exact: true }).click();
  await expect(manuscript.locator("strong")).toHaveText("receive");
  await manuscript.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("She carried the letter home");
  await expect(punctuationFlags.filter({ hasText: "home" })).toBeVisible();
  await punctuationFlags.filter({ hasText: "home" }).click();
  await punctDialog.getByRole("button", { name: /Insert period/ }).click();
  await expect(manuscript).toContainText("She carried the letter home.");
  await expect(punctuationFlags).toHaveCount(0);

  await page.getByRole("button", { name: "End focus" }).click();
  await page.getByRole("button", { name: "Keep writing" }).click();

  // Turning Live proofreading off in Settings clears all live flags.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText("Ignored words in this project")).toBeVisible();
  const toggle = page.getByRole("switch", { name: "Live proofreading" });
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await expect(spellingFlags).toHaveCount(0);
  await expect(punctuationFlags).toHaveCount(0);
});

test("preflight fixes straight quotes and double spaces, and undo puts them back", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText('She said "hello"  there.');
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved")).toBeVisible();
  await publish(page);
  await page.getByRole("button", { name: "Check before export" }).click();
  const panel = page.getByRole("region", { name: "Preflight" });
  await expect(panel).toContainText("straight quotes");
  await expect(panel).toContainText("double space");
  await page.getByRole("button", { name: "Fix quotes and double spaces" }).click();
  await expect(panel.getByText("Fixed quotes and double spaces.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Back to Publish" }).click();
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText('"hello"');
});

test("the writing font stays on this computer and changes only the page", async ({ page }) => {
  await openDesk(page);
  const before = await page
    .locator(".manuscript")
    .evaluate((el) => getComputedStyle(el).fontFamily);
  expect(before.toLowerCase()).toContain("newsreader");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Writing font").selectOption("literata");
  await page.getByLabel("Writing size").selectOption("22");
  await page.getByRole("button", { name: "Composition" }).click();
  await expect(page.getByLabel("Manuscript")).toBeVisible();
  const family = await page
    .locator(".manuscript")
    .evaluate((el) => getComputedStyle(el).fontFamily);
  const size = await page.locator(".manuscript").evaluate((el) => getComputedStyle(el).fontSize);
  const chrome = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(family).toContain("Literata");
  expect(size).toBe("22px");
  expect(chrome).toContain("Inter");
  const saved = await page.evaluate(() => localStorage.getItem("joy-ui") ?? "");
  expect(saved).toContain("literata");
  await page.reload();
  await page.getByRole("button", { name: "Start a project" }).click();
  await page.getByLabel("Manuscript").waitFor();
  const again = await page.locator(".manuscript").evaluate((el) => getComputedStyle(el).fontFamily);
  const againSize = await page
    .locator(".manuscript")
    .evaluate((el) => getComputedStyle(el).fontSize);
  expect(again).toContain("Literata");
  expect(againSize).toBe("22px");
});

test("a style report counts the book and does not change it", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("She walked quietly. She felt the cold.");
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved")).toBeVisible();
  await publish(page);
  await page.getByRole("button", { name: "Style report" }).click();
  const report = page.getByRole("region", { name: "Style report" });
  await expect(report).toBeVisible();
  await expect(report).toContainText("quietly");
  await expect(report).toContainText("felt");
  await expect(report).toContainText("Nothing here is changed");
  await page.getByRole("button", { name: "Back to Publish" }).click();
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("quietly");
});

test("a page is designed, and Publish uses the design", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "Page Design" }).click();
  await expect(page.getByRole("img", { name: "Page 3" })).toBeVisible();

  await page.getByRole("button", { name: "Classic novel" }).click();
  await expect(page.getByLabel("Text font")).toHaveValue("eb-garamond");
  await expect(page.getByText("A drop cap, centered titles")).toBeVisible();
  const size = page.getByLabel("Text size, points");
  await size.fill("12.5");
  await expect(size).toBeFocused();
  await expect(page.getByText("Your own design.")).toBeVisible();
  await page.getByLabel("Chapter number").selectOption("chapter");

  await page.getByRole("button", { name: "Ebook", exact: true }).click();
  const ebook = page.frameLocator('iframe[title="Ebook preview"]');
  await expect(ebook.getByRole("heading", { name: "Chapter One" })).toBeVisible();

  await page.getByRole("button", { name: "Go to Publish" }).click();
  await expect(page.getByLabel("Page size")).toHaveValue("5.5x8.5");
  await expect(page.getByText("Your own design")).toBeVisible();
  await expect(page.getByText("EB Garamond")).toBeVisible();
  await page.getByRole("button", { name: "Design the pages" }).click();
  await expect(size).toHaveValue("12.5");
});

test("a print trim can be chosen on the book", async ({ page }) => {
  await openDesk(page);
  await publish(page);
  await page.getByLabel("Page size").selectOption("6x9");
  await expect(page.getByLabel("Page size")).toHaveValue("6x9");
  await page.getByLabel(/^Bleed/).check();
  await expect(page.getByLabel(/^Bleed/)).toBeChecked();
});

test("read aloud, typewriter scrolling, and a custom dictionary stay on this computer", async ({
  page,
}) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.evaluate(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    const synth = {
      speak(utter: { text: string; onend: (() => void) | null }) {
        spoken.push(utter.text);
        utter.onend?.();
      },
      cancel() {},
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [],
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => true,
      pause() {},
      resume() {},
      onvoiceschanged: null,
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
  });
  await openMenu(page, "View");
  await page.getByRole("button", { name: "Read aloud" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __spoken?: string[] }).__spoken ?? []))
    .toContain("The harbor was quiet.");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Typewriter scrolling").check();
  await page.getByLabel("Add a dictionary word").fill("Zyrath");
  await page.getByRole("button", { name: "Add word" }).click();
  await expect(page.getByRole("button", { name: "Stop ignoring Zyrath" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("joy-ui"))).toContain('"typewriter":true');
});

test("a saved collection keeps a scene and a search", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await expect(page.getByText("Unsaved")).toBeVisible();
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByLabel("Collection name").fill("Harbor night");
  await page.getByRole("button", { name: "Save this scene" }).click();
  await page.getByRole("button", { name: /Harbor night/ }).click();
  await expect(page.getByRole("button", { name: "Scene 1", exact: true }).last()).toBeVisible();
  await page.getByRole("textbox", { name: "Manuscript" }).click();
  await page.keyboard.press("Control+s");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("harbor");
  await expect(page.getByRole("button", { name: /The harbor was quiet/ })).toBeVisible();
  await page.getByLabel("Collection name").fill("From the search");
  await page.getByRole("button", { name: "Save this search" }).click();
  await expect(page.getByRole("button", { name: /From the search/ })).toBeVisible();
});

test("split view shows another scene beside the page", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("The harbor was quiet.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.locator('[aria-label="Actions for Chapter 1"]').click();
  await page.getByRole("button", { name: "Add scene" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Then the lamp went out.");
  await expect(page.getByText("Saved")).toBeVisible();
  await openMenu(page, "View");
  await page.getByRole("button", { name: "Split view" }).click();
  await expect(page.getByLabel("Other page")).toBeVisible();
  await expect(page.locator(".compare-columns")).toContainText("The harbor was quiet.");
  await expect(page.getByRole("textbox", { name: "Manuscript" })).toContainText(
    "Then the lamp went out.",
  );
  await page.getByRole("button", { name: "One page" }).click();
  await expect(page.getByLabel("Other page")).toHaveCount(0);
});

test("editing a chapter keeps each scene and snapshots the one that changed", async ({ page }) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  await page.keyboard.insertText("The harbor was quiet.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.locator('[aria-label="Actions for Chapter 1"]').click();
  await page.getByRole("button", { name: "Add scene" }).click();
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Then the lamp went out.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.locator('[aria-label="Actions for Chapter 1"]').click();
  await page.getByRole("button", { name: "Edit as one chapter" }).click();
  const chapter = page.getByRole("textbox", { name: "Chapter" });
  await expect(chapter).toContainText("The harbor was quiet.");
  await expect(chapter).toContainText("Then the lamp went out.");
  await page.getByText("The harbor was quiet.").click();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Extra.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "Back to the scene" }).click();
  await page.getByRole("button", { name: "Scene 1", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("The harbor was quiet. Extra.");
  await openMenu(page, "Versions");
  await expect(page.getByRole("button", { name: /Before chapter edit/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Scene 2", exact: true }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Then the lamp went out.");
});

test("a missing scene boundary is not written over the chapter", async ({ page }) => {
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Keep this sentence.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.locator('[aria-label="Actions for Chapter 1"]').click();
  await page.getByRole("button", { name: "Edit as one chapter" }).click();
  const chapter = page.getByRole("textbox", { name: "Chapter" });
  await expect(chapter).toContainText("Keep this sentence.");
  await chapter.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("This should not replace the scene.");
  await expect(page.getByRole("alert")).toContainText("not saved");
  await page.getByRole("button", { name: "Back to the scene" }).click();
  await expect(page.getByLabel("Manuscript")).toContainText("Keep this sentence.");
  await expect(page.getByLabel("Manuscript")).not.toContainText("should not replace");
});

test("a character page lists the scenes they appear in", async ({ page }) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  await page.keyboard.insertText("Ada kept the lamp.");
  await expect(page.getByText("Saved")).toBeVisible();
  await page.getByRole("button", { name: "World", exact: true }).click();
  await openMenu(page, "New entry");
  await page.getByRole("button", { name: "Character", exact: true }).click();
  const name = page.getByLabel("Entry name");
  await name.fill("Ada");
  await name.blur();
  await expect(page.getByRole("heading", { name: "On the page" })).toBeVisible();
  await expect(page.getByText("Book 1 · Chapter 1 · Scene 1")).toBeVisible();
});

test("a compile preset stores a dedication with the book", async ({ page }) => {
  await openDesk(page);
  await publish(page);
  const agent = page.getByRole("button", { name: /Send to an agent/ });
  await agent.click();
  await expect(page.getByRole("button", { name: "Export Word" })).toBeVisible();
  await page.getByText("Front and back pages").click();
  await page.getByLabel("Dedication").fill("For Ada.");
  await page.getByRole("button", { name: "Composition", exact: true }).click();
  await publish(page);
  await page.getByText("Front and back pages").click();
  await expect(page.getByLabel("Dedication")).toHaveValue("For Ada.");
  await expect(agent).toHaveAttribute("aria-pressed", "true");
});
