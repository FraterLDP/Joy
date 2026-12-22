import { expect, test, type Page } from "@playwright/test";
import { createServer } from "node:http";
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
  await page.getByRole("button", { name: "AI", exact: true }).click();
}

async function configureVault(page: Page) {
  await openSettings(page);
  await page.getByLabel("Where AI runs").selectOption("vault");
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

test("asks before AI is used, and Never use AI blocks every request", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url() === local) requests.push(request.url());
  });
  await openDesk(page);
  await brainstorm(page);
  await expect(page.getByRole("heading", { name: "AI is off for this book" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toHaveCount(0);
  await screenshot(page, "off");
  await page.getByRole("button", { name: /Use a model on this computer/ }).click();
  await expect(page.getByLabel("Where AI runs")).toHaveValue("vault");
  await page.getByRole("switch", { name: "Never use AI on this book" }).click();
  await brainstorm(page);
  await expect(page.getByText(/set to Never use AI/)).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0);
  await screenshot(page, "never");
  await writing(page);
  await page.keyboard.press("Control+Shift+L");
  await expect(page.getByRole("complementary", { name: "Writing chat" })).toContainText(
    "Never use AI",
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

test("selection, scope, canon and chapter context appear in the send preview", async ({ page }) => {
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
  await expect(drawer).toContainText("Something from every chapter");
  await drawer.getByLabel("Include canon").uncheck();
  await drawer.getByLabel("Message", { exact: true }).fill("What does the lantern signal?");
  await screenshot(page, "scope-picker");
  await drawer.getByRole("button", { name: "Send message" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Selected passage");
  await expect(preview).toContainText("Includes a summary or extract of each chapter");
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
  await page.getByLabel("Where AI runs").selectOption("connected");
  await page.getByLabel("Model host").selectOption("openai");
  await page.getByLabel("Model name").fill("story");
  await page.getByLabel("API key", { exact: true }).fill("test-key");
  await page.getByLabel("API key", { exact: true }).blur();
  await brainstorm(page);
  await page.getByRole("button", { name: "Plot", exact: true }).last().click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Your own account · OpenAI API · story");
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
  await page.getByRole("button", { name: "Import and backup", exact: true }).click();
  await page.getByLabel("Import a file").setInputFiles({
    name: "Courtyard.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# Chapter 1\n\nAt dawn, Caelen crossed the courtyard.\n"),
  });
  await page.getByLabel("Add to book").selectOption({ label: "New book" });
  await page.getByRole("button", { name: "Add to this book" }).click();
  await expect(page.getByText("Added the chapters to this book.")).toBeVisible();
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await page.getByLabel("Where AI runs").selectOption("vault");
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

test("a large Suggest a fix preview keeps Cancel visible and Escape returns focus", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url() === local) requests.push(request.url());
  });
  await page.setViewportSize({ width: 950, height: 480 });
  await openDesk(page);
  await configureVault(page);
  await writing(page);
  await page.evaluate(async (modulePath) => {
    const { useWorld } = (await import(modulePath)) as typeof import("../src/state/world");
    const { bundle } = useWorld.getState();
    const entries = Array.from({ length: 140 }, (_, index) => ({
      id: `fixture-${index}`,
      title: `Fictional canon entry ${index}`,
      entryType: "character",
      aliases: [],
      tags: [],
      secret: false,
      spoilerLevel: 0,
      fields: [],
      progressions: [],
      links: [],
      body: "A long manuscript context packet. ".repeat(30),
      created: "",
      updated: "",
    }));
    useWorld.setState({ bundle: { ...bundle, entries } });
  }, "/src/state/world.ts");
  await page.getByText("Continuity", { exact: true }).click();
  await page.getByLabel("Continuity mode").selectOption("proactive");
  const trigger = page.getByRole("button", { name: "Ask for a fix" });
  await trigger.click();
  const preview = page.getByRole("dialog", { name: "Suggest a fix" });
  await expect(preview.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await expect(preview.getByRole("button", { name: "Send" })).toBeInViewport({ ratio: 1 });
  await preview.getByText("Sources (141)", { exact: true }).click();
  await expect(preview.getByRole("listitem")).toHaveCount(141);
  await expect(preview.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await preview.getByRole("button", { name: "Cancel" }).click();
  await expect(preview).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("Wiki merges several entries into the selected keeper", async ({ page }) => {
  await openDesk(page);
  await page.getByRole("button", { name: "World", exact: true }).click();
  await page.evaluate(async (modulePath) => {
    const { useWorld } = (await import(modulePath)) as typeof import("../src/state/world");
    const { saveEntry } = useWorld.getState();
    for (const [index, title] of ["Maeve", "Maeve's", "Mave"].entries()) {
      await saveEntry({
        id: `fixture-${index}`,
        title,
        entryType: "character",
        aliases: [],
        tags: [],
        fields: [],
        progressions: [],
        links: [],
        secret: false,
        spoilerLevel: 0,
        body: title,
        created: "",
        updated: "",
      });
    }
  }, "/src/state/world.ts");
  const entries = page.getByRole("complementary", { name: "Entries" });
  await entries.getByRole("button", { name: "Merge entries", exact: true }).click();
  await entries.getByRole("checkbox", { name: /^Maeve\s*character$/i }).check();
  await entries.getByRole("checkbox", { name: /^Maeve's\s*character$/i }).check();
  await page.getByLabel("Keep entry").selectOption({ label: "Maeve" });
  await page.getByRole("button", { name: "Merge 3 entries", exact: true }).click();
  await expect(entries.getByRole("status")).toHaveText("Merged 3 entries into Maeve.");
  await expect(entries.getByRole("button", { name: /^Maeve\s*character$/i })).toBeVisible();
  await expect(entries.getByRole("button", { name: /^Maeve's\s*character$/i })).toHaveCount(0);
  await expect(entries.getByRole("button", { name: /^Mave\s*character$/i })).toHaveCount(0);
});

test("Composition applies a punctuation suggestion only on request", async ({ page }) => {
  await openDesk(page);
  const manuscript = page.getByLabel("Manuscript");
  await manuscript.click();
  await page.keyboard.insertText("Wait,Maeve.");
  await page.getByText("Review punctuation", { exact: true }).click();
  await expect(manuscript).toHaveText("Wait,Maeve.");
  await page.getByRole("button", { name: "Apply spacing change" }).click();
  await expect(manuscript).toHaveText("Wait, Maeve.");
  await expect(page.getByText(/Saved$/)).toBeVisible();
});

test("Writing chat lists Claude and ChatGPT and sends only to the selected approved model", async ({
  page,
}) => {
  await openDesk(page);
  await openSettings(page);
  await page.getByLabel("Where AI runs").selectOption("connected");
  await page.getByLabel("Model host").selectOption("anthropic");
  await page.getByLabel("Model name").fill("claude-story");
  await page.getByLabel("API key", { exact: true }).fill("fake-claude-key");
  await page.getByLabel("API key", { exact: true }).blur();
  await page.evaluate(() => {
    const calls: { command: string; payload: unknown }[] = [];
    const profile = { clientId: "oaiapp_fixture", label: "Writer" };
    const status = { active: profile, saved: [profile] };
    Object.assign(window, {
      joyTestCalls: calls,
      __TAURI_INTERNALS__: {
        invoke: async (command: string, payload: unknown) => {
          calls.push({ command, payload });
          switch (command) {
            case "chatgpt_status":
              return { active: null, saved: [] };
            case "chatgpt_sign_in":
              return status;
            case "chatgpt_models":
              return [{ slug: "gpt-story", display_name: "GPT Story" }];
            case "list_chats":
              return [];
            case "chat_file":
              return null;
            case "chatgpt_complete":
              return "ChatGPT replied with a plot suggestion.";
          }
          throw new Error("Unexpected native command: " + command);
        },
      },
    });
  });
  const accountPanel = page.getByRole("region", { name: "ChatGPT account" });
  // Reopen the panel after installing the desktop command mock.
  await writing(page);
  await openSettings(page);
  await accountPanel.getByRole("button", { name: "Continue with ChatGPT" }).click();
  await expect(accountPanel).toContainText("Signed in as Writer");
  await writing(page);
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const drawer = page.getByRole("complementary", { name: "Writing chat" });
  const models = drawer.getByRole("combobox", { name: "Chat model" });
  await expect(models).toContainText("Claude · claude-story");
  await models.selectOption({ label: "ChatGPT · GPT Story" });
  await drawer.getByRole("button", { name: "Close chat" }).click();
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  await expect(models.locator("option:checked")).toHaveText("ChatGPT · GPT Story");
  await expect(drawer.getByText("Using ChatGPT plan", { exact: true })).toBeVisible();
  await drawer.getByLabel("Message", { exact: true }).fill("Help me develop the subplot.");
  await drawer.getByRole("button", { name: "Send message" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("ChatGPT · GPT Story");
  const sends = () =>
    page.evaluate(() =>
      (window as unknown as { joyTestCalls: { command: string; payload: unknown }[] }).joyTestCalls
        .filter((call) => call.command === "chatgpt_complete")
        .map((call) => call.payload),
    );
  expect(await sends()).toEqual([]);
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(drawer.getByRole("log")).toContainText("ChatGPT replied with a plot suggestion.");
  expect(await sends()).toMatchObject([
    { account: "oaiapp_fixture", model: "gpt-story", input: [{ role: "user" }] },
  ]);
  await models.selectOption({ label: "Claude · claude-story" });
  await drawer.getByLabel("Message", { exact: true }).fill("Check the character arc.");
  await drawer.getByRole("button", { name: "Send message" }).click();
  await expect(preview).toContainText("Claude · claude-story");
  await expect(preview).not.toContainText("ChatGPT replied with a plot suggestion.");
  await preview.getByRole("button", { name: "Cancel" }).click();
  expect(await sends()).toHaveLength(1);
});

test("Connected sends to Google Gemini with the saved key and maps conversation history", async ({
  page,
}) => {
  const calls: {
    url: string;
    key: string;
    body: {
      systemInstruction?: { parts?: { text?: string }[] };
      contents?: { role: string; parts: { text: string }[] }[];
    };
  }[] = [];
  await page.route(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse",
    async (route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "x-goog-api-key,content-type",
        "access-control-allow-methods": "POST,OPTIONS",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      calls.push({
        url: route.request().url(),
        key: route.request().headers()["x-goog-api-key"] ?? "",
        body: route.request().postDataJSON(),
      });
      await route.fulfill({
        headers: { ...headers, "content-type": "text/event-stream" },
        body: `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: "Gemini suggests raising the harbor stakes." }],
              },
            },
          ],
        })}\r\n\r\n`,
      });
    },
  );
  await openDesk(page);
  await openSettings(page);
  await page.getByLabel("Where AI runs").selectOption("connected");
  await page.getByLabel("Model host").selectOption("gemini");
  await page.getByLabel("Model name").fill("gemini-2.5-flash");
  await page.getByLabel("API key", { exact: true }).fill("gemini-test-key");
  await page.getByLabel("API key", { exact: true }).blur();
  await expect(page.getByText("API key saved for this session.")).toBeVisible();
  await expect(page.getByLabel("API key", { exact: true })).toHaveValue("");
  await brainstorm(page);
  await page.getByLabel("Message", { exact: true }).fill("How should the harbor scene end?");
  await page.getByRole("button", { name: "Send message" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Your own account · Gemini · gemini-2.5-flash");
  expect(calls).toHaveLength(0);
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  const thread = page.getByRole("log");
  await expect(thread).toContainText("Gemini suggests raising the harbor stakes.");
  expect(calls).toHaveLength(1);
  expect(calls[0]?.key).toBe("gemini-test-key");
  expect(calls[0]?.url).not.toContain("gemini-test-key");
  expect(JSON.stringify(calls[0]?.body)).not.toContain("gemini-test-key");
  expect(calls[0]?.body.contents?.map(({ role }) => role)).toEqual(["user"]);

  await page.getByLabel("Message", { exact: true }).fill("What follows from that choice?");
  await page.getByRole("button", { name: "Send message" }).click();
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(thread.getByRole("heading", { name: "Reply" })).toHaveCount(2);
  expect(calls[1]?.body.contents?.map(({ role }) => role)).toEqual(["user", "model", "user"]);
});

test("Library imports a markdown guide, surfaces it in search as Library, and feeds it into chat", async ({
  page,
}) => {
  const libraryShots = process.env.JOY_LIBRARY_SCREENSHOTS;
  const captureLibraryShot = async (name: string) => {
    if (!libraryShots) return;
    await page.screenshot({
      path: path.join(libraryShots, `${name}.png`),
      animations: "disabled",
    });
  };

  const sentBodies: string[] = [];
  await page.route(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse",
    async (route) => {
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "x-goog-api-key,content-type",
        "access-control-allow-methods": "POST,OPTIONS",
      };
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers });
        return;
      }
      sentBodies.push(route.request().postData() ?? "");
      await route.fulfill({
        headers: { ...headers, "content-type": "text/event-stream" },
        body: `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    text: 'According to "Tide Magic Guide", salt-glass lanterns must be primed with harbor brine before moonrise.',
                  },
                ],
              },
            },
          ],
        })}\r\n\r\n`,
      });
    },
  );

  await openDesk(page);
  await openSettings(page);
  await page.getByLabel("Where AI runs").selectOption("connected");
  await page.getByLabel("Model host").selectOption("gemini");
  await page.getByLabel("Model name").fill("gemini-2.5-flash");
  await page.getByLabel("API key", { exact: true }).fill("gemini-library-key");
  await page.getByLabel("API key", { exact: true }).blur();

  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByLabel("Add library files").setInputFiles({
    name: "Tide Magic Guide.md",
    mimeType: "text/markdown",
    buffer: Buffer.from(
      "# Salt-Glass Lanterns\n\nSalt-glass lanterns must be primed with harbor brine before moonrise so the copper wick holds steady.\n",
    ),
  });
  await expect(page.getByLabel("Document title")).toHaveValue("Tide Magic Guide");
  await page.getByLabel("Add tag").fill("magic, worldbuilding");
  await page.getByRole("button", { name: "Add tag" }).click();
  await expect(page.getByText("worldbuilding").first()).toBeVisible();

  await captureLibraryShot("library-light");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await captureLibraryShot("library-dark");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });

  await writing(page);
  await expect(page.locator(".binder-tree")).not.toContainText("Tide Magic Guide");
  await page.getByLabel("Search", { exact: true }).fill("moonrise");
  const hit = page.locator(".search-hits button").filter({ hasText: "Tide Magic Guide" });
  await expect(hit).toBeVisible();
  await expect(hit).toContainText("Library");
  await hit.click();
  await expect(page.getByLabel("Document title")).toHaveValue("Tide Magic Guide");
  await page.getByLabel("Search", { exact: true }).fill("");

  await brainstorm(page);
  await page.getByRole("checkbox", { name: "Library", exact: true }).check();
  await page.getByLabel("Message", { exact: true }).fill("How must salt-glass lanterns be primed?");
  await page.getByRole("button", { name: "Send message" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("Tide Magic Guide");
  await expect(preview).toContainText("harbor brine before moonrise");
  expect(sentBodies).toHaveLength(0);

  await preview.getByRole("button", { name: "Send", exact: true }).click();
  const thread = page.getByRole("log");
  await expect(thread).toContainText('According to "Tide Magic Guide"');
  await expect(thread).toContainText("Library sources: Tide Magic Guide");
  expect(sentBodies).toHaveLength(1);
  expect(sentBodies[0]).toContain("Library: Tide Magic Guide");
  expect(sentBodies[0]).toContain("harbor brine before moonrise");

  await captureLibraryShot("chat-library-light");
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
  });
  await captureLibraryShot("chat-library-dark");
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
  await expect(page.getByRole("button", { name: "Draft cards from chapters" })).toHaveCount(0);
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

/** A stand-in for Ollama that writes a little, then waits until it is told to go on. */
async function slowOllama(first: string, rest: string) {
  const requests: { path: string; body: Record<string, unknown> }[] = [];
  let release: () => void = () => undefined;
  const server = createServer((request, response) => {
    response.setHeader("access-control-allow-origin", "*");
    response.setHeader("access-control-allow-headers", "*");
    if (request.method === "OPTIONS") {
      response.end();
      return;
    }
    let raw = "";
    request.on("data", (chunk) => (raw += chunk));
    request.on("end", () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const at = request.url ?? "";
      requests.push({ path: at, body });
      const line = (value: unknown) => response.write(`${JSON.stringify(value)}\n`);
      if (at === "/api/tags") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ models: [{ name: "story:8b" }, { name: "tiny:1b" }] }));
      } else if (at === "/api/show") {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ model_info: { "llama.context_length": 131072 } }));
      } else if (!body.stream) {
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ message: { content: "ready" }, done: true }));
      } else {
        response.setHeader("content-type", "application/x-ndjson");
        line({ message: { content: first }, done: false });
        release = () => {
          line({ message: { content: rest }, done: false });
          line({ message: { content: "" }, done: true, done_reason: "length" });
          response.end();
        };
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(11434, "127.0.0.1", resolve));
  return {
    requests,
    release: () => release(),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

test("a model is picked and tested, and its reply is shown as it is written", async ({ page }) => {
  const ollama = await slowOllama("Ada would ", "keep the lamp, because");
  try {
    await openDesk(page);
    await openSettings(page);
    await expect(page.getByLabel("Model host")).toHaveCount(0);
    await page.getByLabel("Where AI runs").selectOption("vault");
    await expect(page.getByLabel("Model host").locator("option")).toHaveText([
      "None",
      /Ollama/,
      /LM Studio/,
    ]);
    await page.getByLabel("Model host").selectOption("ollama");
    await expect(page.getByRole("button", { name: "Test the model" })).toBeDisabled();
    await page.getByRole("button", { name: "Look for models" }).click();
    await expect(page.getByText("2 models found.")).toBeVisible();
    await page.getByLabel("Model", { exact: true }).selectOption("story:8b");
    await page.getByRole("button", { name: "Test the model" }).click();
    await expect(page.getByText(/^story:8b answered in/)).toBeVisible();
    expect(JSON.stringify(ollama.requests.at(-1))).not.toContain("Scene");
    await page.getByRole("switch", { name: "Show what will be sent", exact: true }).click();

    await brainstorm(page);
    const thread = page.getByRole("log");
    const message = page.getByLabel("Message", { exact: true });
    await message.fill("What would Ada keep?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(thread).toContainText("Ada would");
    await expect(page.getByRole("status")).toHaveText("Writing…");
    ollama.release();
    await expect(thread).toContainText("Ada would keep the lamp, because");
    await expect(thread).toContainText("This reply was cut short. The model ran out of room.");
    // The port is fixed, so a test running beside this one can reach the same stand-in.
    const latest = () =>
      ollama.requests
        .filter(({ body }) => JSON.stringify(body).includes("What would Ada keep?"))
        .at(-1)?.body;
    const chat = latest() as { options: { num_ctx: number } };
    expect(chat.options.num_ctx).toBe(8192);

    await page.getByRole("button", { name: "Continue the reply" }).click();
    await expect(thread.getByText("Ada would", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(thread).toContainText("You stopped this reply.");
    const sent = latest() as { messages: { role: string }[] };
    expect(sent.messages.map(({ role }) => role)).toEqual(["system", "user", "assistant", "user"]);

    await openSettings(page);
    await page.getByLabel("Where AI runs").selectOption("connected");
    await expect(page.getByLabel("Model host")).toHaveValue("");
    await expect(page.getByLabel("Model host").locator("option")).toHaveText([
      "None",
      "Anthropic",
      "OpenAI",
      "Google Gemini",
    ]);
  } finally {
    await ollama.close();
  }
});

test("a chapter is summarized once, after a preview, and the summary goes with a book question", async ({
  page,
}) => {
  const sent: string[] = [];
  await page.route(local, async (route) => {
    sent.push(route.request().postData() ?? "");
    await route.fulfill({ json: { message: { content: "Ada guards the lamp until dawn." } } });
  });
  await openDesk(page);
  await configureVault(page);
  await writing(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.insertText("Ada kept the lantern burning against the wind. ".repeat(40));
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await brainstorm(page);
  await page.getByLabel("Manuscript scope").selectOption("book");
  await expect(page.getByText(/sees only the opening, middle, and end of 1 chapter/)).toBeVisible();
  await page.getByRole("button", { name: "Write summaries (1)" }).click();
  const preview = page.getByRole("dialog", { name: "Summary preview" });
  await expect(preview).toContainText("The full text of 1 chapter to Ollama · story, in 1 request");
  await expect(preview.getByRole("button", { name: "Cancel" })).toBeFocused();
  await screenshot(page, "summary-preview");
  await preview.getByRole("button", { name: "Cancel" }).click();
  await expect(preview).toHaveCount(0);
  expect(sent).toHaveLength(0);

  await page.getByRole("button", { name: "Write summaries (1)" }).click();
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("1 summary written.")).toBeVisible();
  await expect(page.getByText("Every chapter in scope has a summary.")).toBeVisible();
  expect(sent).toHaveLength(1);

  await page.getByLabel("Message", { exact: true }).fill("What does Ada do?");
  await page.getByRole("button", { name: "Send message" }).click();
  const send = page.getByRole("dialog", { name: "Send preview" });
  await expect(send).toContainText("Chapter 1 (summary)");
  await expect(send).toContainText("Ada guards the lamp until dawn.");
  await send.getByRole("button", { name: "Cancel" }).click();

  await writing(page);
  await page.getByLabel("Manuscript").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("Then the lamp went out.");
  await expect(page.getByText(/· Saved$/)).toBeVisible();
  await brainstorm(page);
  await page.getByLabel("Manuscript scope").selectOption("book");
  await expect(page.getByRole("button", { name: "Update summaries (1)" })).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("chat suggests edits that change the scene only when each one is accepted", async ({
  page,
}) => {
  const sent: { system: string; user: string }[] = [];
  const replies = [
    {
      note: "Tightened the opening.",
      edits: [
        { find: "came down the hill", replace: "stumbled down the hill" },
        // Straight quotes, where the scene has curly ones.
        { find: '"Wait," she said.', replace: '"Wait."' },
        { find: "words that are not there", replace: "anything" },
      ],
    },
    { note: "Shorter still.", edits: [{ find: "The rain was cold.", replace: "" }] },
  ];
  await page.route(local, async (route) => {
    const { messages } = route.request().postDataJSON();
    sent.push({ system: messages[0].content, user: messages.at(-1).content });
    await route.fulfill({ json: { message: { content: JSON.stringify(replies.shift()) } } });
  });
  await openDesk(page);
  await configureVault(page);
  await writing(page);
  const manuscript = page.getByRole("textbox", { name: "Manuscript" });
  await manuscript.click();
  await page.keyboard.insertText("Maeve came down the hill. “Wait,” she said. The rain was cold.");
  await page.getByRole("button", { name: "Chat", exact: true }).click();
  const drawer = page.getByRole("complementary", { name: "Writing chat" });
  await drawer.getByLabel("Message", { exact: true }).fill("Tighten this.");
  // Not saved yet: the last words typed must still reach the model.
  await drawer.getByRole("button", { name: "Suggest edits" }).click();
  const preview = page.getByRole("dialog", { name: "Send preview" });
  await expect(preview).toContainText("The rain was cold.");
  await preview.getByText("Instructions sent with it").click();
  await expect(preview).toContainText("Make only the changes the writer asks for");
  await screenshot(page, "edit-preview");
  await preview.getByRole("button", { name: "Send", exact: true }).click();

  const card = drawer.getByRole("article", { name: "Revision: Tighten this." });
  await expect(card).toContainText("From Ollama · story");
  // Not in the margin as well, while the chat is open.
  await expect(page.getByRole("article", { name: /^Revision/ })).toHaveCount(1);
  await expect(drawer).toContainText("Tightened the opening. 2 changes suggested for Scene 1.");
  await expect(drawer).toContainText("1 change left out");
  await expect(manuscript).toContainText("Maeve came down the hill.");
  await screenshot(page, "edit-suggestions");

  await card.getByRole("button", { name: "Accept change 1" }).click();
  await expect(manuscript).toContainText("Maeve stumbled down the hill.");
  await expect(manuscript).toContainText("“Wait,” she said.");
  await expect(drawer).toContainText("A snapshot of the earlier text is in Versions.");

  // A retry sets aside what was still open, and keeps what was accepted.
  await drawer.getByRole("button", { name: "Retry last reply" }).click();
  await expect(preview).toContainText("Maeve stumbled down the hill.");
  await preview.getByRole("button", { name: "Send", exact: true }).click();
  await expect(drawer).toContainText("Shorter still. 1 change suggested");
  await card.getByRole("button", { name: "Accept all" }).click();
  await expect(manuscript).toHaveText("Maeve stumbled down the hill. “Wait,” she said. ");
  await expect(card.getByRole("button")).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[0]?.user).toBe("Suggest edits\nTighten this.");

  await drawer.getByRole("button", { name: "Close chat" }).click();
  await expect(page.getByRole("article", { name: /^Revision/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Versions", exact: true }).click();
  await expect(page.getByRole("button", { name: /Before a suggested revision/ })).toHaveCount(2);

  // The record says what was asked and accepted, and none of the words.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "This project", exact: true }).click();
  const record = page.locator("#record");
  await expect(record).toContainText("AI was asked 2 times, using Ollama · story.");
  await expect(record).toContainText("2 suggestions went into the manuscript");
  await expect(record).toContainText("None of them wrote a whole sentence.");
  await record.getByRole("button", { name: "Read it first" }).click();
  await expect(record).toContainText("Suggest edits, Ollama · story: 2 times");
  await expect(record).not.toContainText(/Maeve|Tighten/);
  await screenshot(page, "record");
});
