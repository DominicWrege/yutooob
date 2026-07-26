import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },

  webServer: [
    {
      command: "pnpm dev:backend",
      port: 3001,
      timeout: 15_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "pnpm dev:frontend",
      port: 5173,
      timeout: 15_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "pnpm dev:proxy",
      port: 8080,
      timeout: 10_000,
      reuseExistingServer: !process.env.CI,
    },
  ],

  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },

  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        launchOptions: {
          executablePath: "/home/barnabas/.nix-profile/bin/chromium",
        },
      },
    },
  ],
});
