import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const local = "http://127.0.0.1:11434/api/chat";
const captureTo = process.env.JOY_CHAT_SCREENSHOTS;

async function screenshot(page: Page, name: string) {
  if (captureTo)
    await page.screenshot({
      path: path.join(captureTo, `${name}.jpg`),
      type: "jpeg",
      quality: 84,
      animations: "disabled",
    });
}

async function openDesk(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("joy-wizard", "done");
    localStorage.setItem("joy-ai-choice", "off");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start a project" }).click();
  await expect(page.getByLabel("Manuscript")).toBeVisible();
}

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
}

async function configureVault(page: Page) {
  await openSettings(page);
  await page.getByLabel("AI privacy").selectOption("vault");
  await page.getByLabel("Model host").selectOption("ollama");
  await page.getByLabel("Model name").fill("story");
  await expect(page.getByLabel("Model name")).toHaveValue("story");
}

async function brainstorm(page: Page) {
  await page.getByRole("button", { name: "Brainstorm", exact: true }).click();
}

async function writing(page: Page) {
  await page.getByRole("button", { name: "Composition", exact: true }).click();
}

test("blocks Off and Sanctuary before any request and links to AI settings", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url() === local) requests.push(request.url());
  });
  await openDesk(page);
  await brainstorm(page);
  await expect(page.getByText(/AI is off for this project/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCount(0);
  await screenshot(page, "off");
  await page.getByRole("link", { name: "AI settings" }).click();
  await expect(page.getByLabel("AI privacy")).toBeVisible();
  await page.getByRole("switch", { name: "Sanctuary", exact: true }).click();
  await brainstorm(page);
  await expect(page.getByText(/Sanctuary seals this project/)).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0);
  await screenshot(page, "sanctuary");
  await writing(page);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("complementary", { name: "Writing chat" })).toContainText(
    "Sanctuary",
  );
  expect(requests).toEqual([]);
});

test("previews and cancels, then sends the thread and manages conversation history", async ({
  page,
}) => {
  const payloads: { role: string; content: string }[][] = [];
  await page.route(local, async (route) => {
    payloads.push(route.request().postDataJSON().messages);
    await route.fulfill({
      json: {
        message: {
          content:
            "Give her a choice between guarding the lamp and trusting a stranger to carry it.",
        },
      },
    });
  });
  await openDesk(page);
  await configureVault(page);
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "New entry", exact: true }).click();
  await page.getByRole("button", { name: "Character", exact: true }).click();
  const title = page.getByRole("textbox", { name: "Entry name" });
  await title.fill("Ada Voss");
  await title.blur();
  await expect(page.getByRole("button", { name: /Ada Voss/ })).toBeVisible();
  await writing(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText(
    "Ada set the lamp against the harbor wall. The tide was halfway to the steps.",
  );
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await brainstorm(page);
  await page.getByRole("button", { name: "Character", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("What does this person want");
  await expect(preview).toContainText("Ada set the lamp");
  await expect(preview).toContainText("Entry: Ada Voss");
  await screenshot(page, "send-preview");
  await preview.getByRole("button", { name: "Cancel" }).click();
  expect(payloads).toHaveLength(0);
  await page.getByRole("button", { name: "Send message" }).click();
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  const thread = page.getByRole("log");
  await expect(thread).toContainText("Give her a choice");
  await expect(thread.getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await expect(thread.getByRole("button", { name: /Insert/ })).toHaveCount(0);
  await screenshot(page, "brainstorm-chat");

  await page.getByLabel("Message", { exact: true }).fill("How would the stranger react?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(preview).toContainText("Conversation history");
  await expect(preview).toContainText("Give her a choice");
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(thread.getByRole("heading", { name: "Reply" })).toHaveCount(2);
  expect(payloads[1]?.map(({ role }) => role)).toEqual(["system", "user", "assistant", "user"]);

  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page.getByLabel("Conversation title").fill("The harbor lamp");
  await page.getByRole("button", { name: "Save title" }).click();
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(thread.getByRole("heading", { name: "Reply" })).toHaveCount(0);
  await writing(page);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const drawer = page.getByRole("complementary", { name: "Writing chat" });
  await expect(drawer.getByRole("combobox", { name: "Conversation", exact: true })).toContainText(
    "The harbor lamp",
  );
  await expect(drawer.getByRole("log")).toContainText("How would the stranger react?");
  await expect(page.getByRole("button", { name: "Ask the margin" })).toBeAttached();
  await screenshot(page, "writing-chat");
  await drawer.getByRole("button", { name: "Delete", exact: true }).click();
  await drawer.getByRole("button", { name: "Delete conversation" }).click();
  await expect(
    drawer.getByRole("combobox", { name: "Conversation", exact: true }),
  ).not.toContainText("The harbor lamp");
  await expect(drawer.getByLabel("Message", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toBeFocused();
  await expect(page.getByLabel("Manuscript")).toHaveText(
    "Ada set the lamp against the harbor wall. The tide was halfway to the steps.",
  );
});

test("selection, scope, canon and locally summarized context appear in the send preview", async ({
  page,
}) => {
  await openDesk(page);
  await configureVault(page);
  await writing(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Ada kept the lantern burning.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await page.keyboard.press("Shift+Home");
  await page.getByRole("button", { name: "Ask about selection" }).click();
  const drawer = page.getByRole("complementary", { name: "Writing chat" });
  await expect(drawer).toContainText("Selected passage");
  await expect(drawer).toContainText("Ada kept the lantern burning.");
  await drawer.getByLabel("Manuscript scope").selectOption("series");
  await expect(drawer).toContainText("Local chapter summaries");
  await drawer.getByLabel("Include canon").uncheck();
  await drawer.getByLabel("Message", { exact: true }).fill("What does the lantern signal?");
  await screenshot(page, "scope-picker");
  await drawer.getByRole("button", { name: "Send message" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Selected passage");
  await expect(preview).toContainText("local summary");
  await preview.getByRole("button", { name: "Cancel" }).click();
});

test("focus setting, memory-only history, preview bypass, provider error, Stop and Retry", async ({
  page,
}) => {
  let requests = 0;
  let release: () => void = () => undefined;
  const first = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(local, async (route) => {
    requests += 1;
    if (requests === 1) {
      await first;
      await route
        .fulfill({ json: { message: { content: "Stopped reply" } } })
        .catch(() => undefined);
    } else if (requests === 2) {
      await route.fulfill({
        status: 402,
        json: { error: { message: "credit balance is too low" } },
      });
    } else {
      await route.fulfill({ json: { message: { content: "Recovered reply" } } });
    }
  });
  await openDesk(page);
  await configureVault(page);
  await page.getByRole("switch", { name: "Show what will be sent", exact: true }).click();
  await page.getByLabel("Don’t save chat history").check();
  await writing(page);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Begin", exact: true }).click();
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "End focus", exact: true }).click();
  await page.getByRole("button", { name: "Keep writing" }).click();
  await openSettings(page);
  await page.getByLabel("Allow chat in focus").check();
  await writing(page);
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.getByRole("button", { name: "Begin", exact: true }).click();
  await page.keyboard.press("Control+Shift+L");
  const drawer = page.getByRole("complementary", { name: "Writing chat" });
  await expect(drawer).toContainText("Chat history stays in memory");
  await drawer.getByLabel("Message", { exact: true }).fill("Check the lantern.");
  await drawer.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => requests).toBe(1);
  await drawer.getByRole("button", { name: "Stop", exact: true }).click();
  release();
  await expect(drawer).toContainText("Stopped. You can retry");
  await expect(page.getByRole("dialog", { name: "Send preview" })).toHaveCount(0);
  await drawer.getByRole("button", { name: "Retry last reply" }).click();
  await expect(drawer.getByRole("alert")).toContainText("out of credit");
  await drawer.getByRole("button", { name: "Retry last reply" }).click();
  await expect(drawer.getByRole("log")).toContainText("Recovered reply");
  await expect(drawer.getByRole("log")).not.toContainText("Stopped reply");
  await expect(drawer.getByRole("heading", { name: "You", exact: true })).toHaveCount(1);
  await drawer.getByRole("button", { name: "Close chat" }).click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(drawer.getByRole("log")).toContainText("Recovered reply");
  await drawer.getByRole("button", { name: "Close chat" }).click();
  await page.getByRole("button", { name: "End focus", exact: true }).click();
  await page.getByRole("button", { name: "Keep writing" }).click();
  await openSettings(page);
  await page.getByLabel("Don’t save chat history").uncheck();
  await brainstorm(page);
  await expect(page.getByRole("log")).not.toContainText("Recovered reply");
});

test("Connected uses the chosen provider and explains a rejected API key", async ({ page }) => {
  let key = "";
  await page.route("https://api.openai.com/v1/chat/completions", async (route) => {
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-methods": "POST,OPTIONS",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    key = route.request().headers().authorization ?? "";
    await route.fulfill({ status: 401, headers, json: { error: { code: "invalid_api_key" } } });
  });
  await openDesk(page);
  await openSettings(page);
  await page.getByLabel("AI privacy").selectOption("connected");
  await page.getByLabel("Model host").selectOption("openai");
  await page.getByLabel("Model name").fill("story");
  await page.getByLabel("API key", { exact: true }).fill("test-key");
  await page.getByLabel("API key", { exact: true }).blur();
  await brainstorm(page);
  await page.getByRole("button", { name: "Plot", exact: true }).last().click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Connected · openai");
  expect(key).toBe("");
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Check your API key");
  expect(key).toBe("Bearer test-key");
});

test("Pioneer imports into a new book and previews canon fill before saving a card", async ({
  page,
}) => {
  const packets: string[] = [];
  await page.route("http://127.0.0.1:11434/api/chat", async (route) => {
    packets.push(route.request().postData() ?? "");
    await route.fulfill({
      json: {
        message: {
          content: '{"entries":[{"name":"Caelen","type":"character","summary":"A bard."}]}',
        },
      },
    });
  });
  await openDesk(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Courtyard.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Chapter 1\n\nAt dawn, Caelen crossed the courtyard.\n"),
  });
  await page.getByLabel("Add to book").selectOption({ label: "New book" });
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await page.getByLabel("AI privacy").selectOption("vault");
  await page.getByLabel("Model host").selectOption("ollama");
  await page.getByLabel("Model name").fill("story");
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.getByRole("button", { name: "Fill from book", exact: true }).click();
  await page.getByLabel("Book to read").selectOption({ label: "Courtyard" });
  await page.getByRole("button", { name: "Fill cards with AI" }).click();
  const preview = page.getByRole("dialog", { name: "Fill canon cards" });
  await expect(preview).toContainText("1 request");
  await preview.getByText(/First part:/).click();
  await expect(preview).toContainText("Caelen crossed the courtyard");
  expect(packets).toHaveLength(0);
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  const proposals = page.getByRole("region", { name: "Proposed cards" });
  await expect(proposals).toContainText("Caelen");
  expect(packets).toHaveLength(1);
  await page.getByRole("button", { name: "Wiki", exact: true }).click();
  await expect(page.getByRole("button", { name: /Caelen/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Fill from book", exact: true }).click();
  await proposals.getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByRole("button", { name: "Wiki", exact: true }).click();
  await expect(page.getByRole("button", { name: /Caelen/ })).toBeVisible();
});

test("Pioneer drafts plot cards from chapters behind a preview and adds only accepted ones", async ({
  page,
}) => {
  const packets: string[] = [];
  await page.route(local, async (route) => {
    packets.push(route.request().postData() ?? "");
    await route.fulfill({
      json: {
        message: {
          content:
            '{"cards":[{"title":"The court sits","pov":"Calas","goal":"Clear his name","plotline":"Main"},{"title":"A letter arrives","plotline":"Arabella"}]}',
        },
      },
    });
  });
  await openDesk(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Calas stood before the court.");
  await expect(page.getByText("Saved")).toBeVisible();

  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await page.getByRole("button", { name: "Draft cards from chapters" }).click();
  await expect(page.getByText(/AI is off for this project/)).toBeVisible();
  expect(packets).toHaveLength(0);

  await configureVault(page);
  await page.getByRole("button", { name: "Plot", exact: true }).click();
  await page.getByRole("button", { name: "Draft cards from chapters" }).click();
  const preview = page.getByRole("dialog", { name: "Draft plot cards" });
  await expect(preview).toContainText("1 request");
  await preview.getByText(/First part:/).click();
  await expect(preview).toContainText("Calas stood before the court.");
  expect(packets).toHaveLength(0);
  await preview.getByRole("button", { name: "Send", exact: true }).click();

  const drafts = page.getByRole("region", { name: "Proposed plot cards" });
  await expect(drafts.getByLabel("Card title").first()).toHaveValue("The court sits");
  expect(packets).toHaveLength(1);
  await expect(page.getByRole("button", { name: /The court sits/ })).toHaveCount(0);

  await drafts.getByRole("button", { name: "Accept", exact: true }).first().click();
  await expect(page.getByRole("button", { name: /The court sits/ })).toBeVisible();
  await drafts.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(drafts).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Rename plot line Arabella" })).toHaveCount(0);
  expect(packets).toHaveLength(1);
});
