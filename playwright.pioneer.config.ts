import { defineConfig } from "@playwright/test";
import classic from "./playwright.config";

export default defineConfig({
  ...classic,
  projects: [{ name: "Pioneer", testMatch: "ai-chat.spec.ts", testIgnore: [] }],
  testIgnore: [],
  outputDir: "test-results/pioneer",
  use: { ...classic.use, baseURL: "http://localhost:1421", viewport: { width: 1280, height: 840 } },
  webServer: {
    command: "npm run dev -- --port 1421",
    env: { JOY_EDITION: "pioneer" },
    url: "http://localhost:1421",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
