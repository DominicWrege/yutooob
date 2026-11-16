import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

// The suite signs in against the local fixture IdP (packages/dev-idp) instead of
// Authelia, so the authorization code flow is exercised end to end offline.
const testDatabasePath = process.env.TEST_DATABASE_PATH || "/tmp/yutooob-test.db";

// Playwright's own browser download does not run on NixOS — the bundled builds
// expect an FHS layout — so the browser comes from nixpkgs instead. The dev
// shell and the CI check set CHROMIUM_PATH; the profile path is the fallback
// that keeps a plain `pnpm test` working on a machine without the shell.
const nixProfileChromium = "/home/barnabas/.nix-profile/bin/chromium";
const executablePath =
  process.env.CHROMIUM_PATH ?? (existsSync(nixProfileChromium) ? nixProfileChromium : undefined);

const launchOptions = {
  ...(executablePath === undefined ? {} : { executablePath }),
  // Chromium's sandbox needs privileges a CI container generally does not have,
  // and a small /dev/shm makes it crash rather than fail cleanly. Both flags are
  // the standard remedy, and they are scoped to CI so a local run still uses the
  // real sandbox.
  ...(process.env.CI ? { args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
};

const idpEnv = {
  DATABASE_PATH: testDatabasePath,
  // The suite drives far more requests than a person does, from one client
  // address: the per-client budgets would answer 429 mid-run. Gate on the
  // limits themselves elsewhere; here the app is what is under test.
  RATE_LIMIT_MAX: "10000",
  OIDC_ISSUER: "http://localhost:9091",
  OIDC_CLIENT_ID: "yutooob-dev",
  OIDC_CLIENT_SECRET: "dev-secret",
  OIDC_REDIRECT_URI: "http://localhost:5173/api/auth/callback",
  SESSION_SECRET: "test-session-secret",
  // The SponsorBlock tests drive a local stub, so the suite never adds load to
  // the real crowd-run service nor depends on its data.
  SPONSORBLOCK_API_URL: "http://127.0.0.1:9092",
};

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./tests/global-setup.ts",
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
      env: { ...process.env, ...idpEnv } as Record<string, string>,
    },
    {
      command: "pnpm dev:frontend",
      port: 5173,
      timeout: 15_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Deterministic stand-in for the SponsorBlock API used by the
      // `/api/sponsorblock` tests; behaviour is chosen by video id.
      command: "node tests/support/sponsorblock-stub.mjs",
      port: 9092,
      timeout: 15_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "pnpm dev:idp",
      url: "http://localhost:9091/.well-known/openid-configuration",
      timeout: 15_000,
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
        launchOptions,
      },
    },
  ],
});
