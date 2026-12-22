import { defineConfig, devices } from "@playwright/test";

const chrome = process.env.CHROME_PATH || "/usr/local/bin/google-chrome";

export default defineConfig({
  testDir: "e2e",
  testIgnore: "ai-chat.spec.ts",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://localhost:1420",
    headless: true,
    launchOptions: {
      executablePath: chrome,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    },
    ...devices["Desktop Chrome"],
  },
  projects: [
    { name: "Desktop", testIgnore: ["mobile.spec.ts", "ai-chat.spec.ts"] },
    ...(["iPhone 15", "Pixel 7"] as const).map((name) => ({
      name,
      testMatch: "mobile.spec.ts",
      use: {
        ...devices[name],
        defaultBrowserType: "chromium" as const,
        browserName: "chromium" as const,
      },
    })),
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:1420",
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
