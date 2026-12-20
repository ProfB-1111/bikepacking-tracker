import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.MOCK_PORT || 8787);

export default defineConfig({
  testDir: "./specs",
  // One mock Worker with one KV for all tests, reset before each: run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  use: { trace: "off", serviceWorkers: "allow", timezoneId: "America/New_York", locale: "en-US" },
  webServer: {
    command: "node mock/server.mjs",
    url: `http://127.0.0.1:${PORT}/__mock/kv`,
    env: { PORT: String(PORT) },
    reuseExistingServer: !process.env.CI,
    stdout: "pipe",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    // Phone width (390 px). Chromium, so no iPhone WebKit quirks: GUESS that's enough for layout checks.
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
