import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser and the real API against a fresh local database filled with demo data.
//   npm run test:e2e
const port = process.env.E2E_PORT ?? "5199";
export const BASE = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  // One database is shared by every test, so they run one after another.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 8_000 },
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: BASE,
    locale: "gu-IN",
    timezoneId: "Asia/Kolkata",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `${BASE}/api/setup/status`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
