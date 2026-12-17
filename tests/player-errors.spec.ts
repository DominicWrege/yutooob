import { expect, test } from "@playwright/test";

/**
 * A blocked player response must name YouTube's reason instead of the generic
 * "No SABR streaming data" error. The `/player` response is stubbed because the
 * bot check depends on the network address YouTube sees.
 */
test("the player overlay shows YouTube's bot-check reason", async ({ page }) => {
  await page.route("**/api/youtube/po-token/**", (route) =>
    route.fulfill({ json: { token: "stub-token" } }),
  );

  await page.route("**/api/proxy/**", async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();

    let body: { videoId?: string } | null = null;
    try {
      body = request.postDataJSON() as { videoId?: string };
    } catch {
      body = null;
    }
    if (!body?.videoId) return route.continue();

    return route.fulfill({
      json: {
        playabilityStatus: {
          status: "LOGIN_REQUIRED",
          reason: "Sign in to confirm you’re not a bot",
        },
      },
    });
  });

  await page.goto("/watch?v=J2aJlb-bmuM");

  await expect(page.getByTestId("player-error-overlay")).toContainText(
    'YouTube is blocking playback with a bot check: "Sign in to confirm you’re not a bot". Try again later or from a different network.',
  );
});
