import { test, expect } from "@playwright/test";

import {
  DEFAULT_LANDING_URL,
  isValidLandingUrl,
  resolveLandingUrl,
} from "../packages/backend/src/lib/landingUrl";

/**
 * The landing path is server configuration (`LANDING_URL` → `/api/config`). It
 * decides where an anonymous visitor goes when they open "/", so it is parsed
 * strictly: only in-app paths are accepted, and the browser falls back to the
 * default when the backend is unreachable or the path is not a route.
 */

test.describe("landing URL resolution", () => {
  test("no configuration uses the default overview", () => {
    expect(resolveLandingUrl(undefined)).toBe(DEFAULT_LANDING_URL);
    expect(resolveLandingUrl("")).toBe(DEFAULT_LANDING_URL);
    expect(resolveLandingUrl("   ")).toBe(DEFAULT_LANDING_URL);
  });

  test("an in-app path is used as configured", () => {
    expect(resolveLandingUrl("/search?q=lofi")).toBe("/search?q=lofi");
    expect(resolveLandingUrl("  /channel/UCuAXFkgsw1L7xaCfnd5JJOw  ")).toBe(
      "/channel/UCuAXFkgsw1L7xaCfnd5JJOw",
    );
    expect(resolveLandingUrl("/playlist/PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI")).toBe(
      "/playlist/PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI",
    );
  });

  test("absolute URLs and other hosts are rejected", () => {
    expect(resolveLandingUrl("https://example.com/watch?v=x")).toBe(DEFAULT_LANDING_URL);
    expect(resolveLandingUrl("//example.com/watch?v=x")).toBe(DEFAULT_LANDING_URL);
    expect(resolveLandingUrl("javascript:alert(1)")).toBe(DEFAULT_LANDING_URL);
    expect(resolveLandingUrl("watch?v=x")).toBe(DEFAULT_LANDING_URL);
  });

  test("the root path itself is not a landing target", () => {
    // "/" has no view of its own; accepting it would redirect in a loop.
    expect(isValidLandingUrl("/")).toBe(false);
    expect(resolveLandingUrl("/")).toBe(DEFAULT_LANDING_URL);
  });
});

test.describe("landing redirect", () => {
  test("anonymous visitors follow the configured landing path", async ({ page }) => {
    await page.route("**/api/config", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ landingUrl: "/search?q=landing" }),
      }),
    );

    await page.goto("/");
    await expect(page).toHaveURL(/\/search\?q=landing$/);
    await expect(page.locator('a[href^="/watch?v="]').first()).toBeVisible({
      timeout: 20_000,
    });
  });

  test("an unknown landing path falls back to the default overview", async ({ page }) => {
    await page.route("**/api/config", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ landingUrl: "/no-such-page" }),
      }),
    );

    await page.goto("/");
    await expect(page).toHaveURL(/\/popular$/);
  });

  test("an unreachable config endpoint keeps the default overview", async ({ page }) => {
    await page.route("**/api/config", (route) => route.fulfill({ status: 500, body: "boom" }));

    await page.goto("/");
    await expect(page).toHaveURL(/\/popular$/);
  });
});
