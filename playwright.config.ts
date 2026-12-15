import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  webServer: { command: "npm run build && npm run start -- -p 3100", url: "http://localhost:3100", timeout: 240_000, reuseExistingServer: false },
  use: { baseURL: "http://localhost:3100", browserName: "chromium" },
});
