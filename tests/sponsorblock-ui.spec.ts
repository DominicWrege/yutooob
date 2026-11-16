import { expect, test } from "@playwright/test";

/**
 * The skip loop, exercised against the real player with the segment lookup
 * intercepted: playback itself stays the real SABR path, while the segments are
 * a fixed range starting at zero so the first progress event lands inside it.
 */

const VIDEO_ID = "dQw4w9WgXcQ";

test("skips a caught segment and undoes it on request", async ({ page }) => {
  test.setTimeout(120_000);

  await page.route("**/api/sponsorblock/*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        segments: [
          {
            uuid: "test-sponsor",
            category: "sponsor",
            start: 0,
            end: 120,
            votes: 5,
            locked: false,
          },
        ],
        fetchedAt: new Date().toISOString(),
        stale: false,
      }),
    }),
  );

  await page.goto(`/watch?v=${VIDEO_ID}`);
  await expect(page.locator("#player-container")).toBeVisible({ timeout: 30_000 });

  const video = page.locator("video").first();
  await expect(video).toBeAttached({ timeout: 30_000 });

  // Unmuted autoplay is blocked without a gesture, so start playback the same
  // way the player tests do. The first progress event after this is at 0s,
  // which is inside the intercepted segment.
  await video.evaluate((element: HTMLVideoElement) => element.play());

  const toast = page.getByText("Skipped sponsor");
  await expect(toast).toBeVisible({ timeout: 30_000 });

  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), {
      timeout: 20_000,
    })
    .toBeGreaterThan(100);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(toast).toBeHidden();

  // Undo returns to where the skip started…
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), {
      timeout: 20_000,
    })
    .toBeLessThan(10);

  // …and opts out for the rest of the video: playback through the same range
  // must not be yanked forward again.
  await page.waitForTimeout(2_000);
  const currentTime = await video.evaluate((element: HTMLVideoElement) => element.currentTime);
  expect(currentTime).toBeLessThan(15);
});
