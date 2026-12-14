import { expect, test } from "@playwright/test";

/**
 * The playlist a video was opened from. The queue is stubbed so the fixture is
 * deterministic; the videos themselves are real, because clicking a row loads
 * one in the player.
 */
const FIRST = "J2aJlb-bmuM";
const SECOND = "dQw4w9WgXcQ";

function item(id: string, title: string, channelName: string) {
  return {
    id,
    title,
    description: null,
    thumbnails: [],
    channel: { id: "UCTest", name: channelName, handle: null, thumbnails: [] },
    duration: 100,
    viewCount: 10,
    publishedAt: "2026-01-01T00:00:00.000Z",
    isLive: false,
  };
}

test.describe("Playlist panel", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/youtube/playlist/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          playlist: {
            id: "PLTEST123",
            title: "Test playlist",
            description: null,
            thumbnails: [],
            videoCount: 2,
            viewCount: null,
            lastUpdated: null,
            channel: { id: "UCTest", name: "Test channel", handle: null, thumbnails: [] },
          },
          items: [
            item(FIRST, "First video", "Test channel"),
            item(SECOND, "Second video", "Other channel"),
          ],
          continuation: null,
          estimatedResults: 2,
        }),
      }),
    );
  });

  test("shows the active playlist and follows the current video", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(`/watch?v=${FIRST}&list=PLTEST123`);

    const panel = page.getByTestId("playlist-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: "Test playlist" })).toBeVisible();
    await expect(panel).toContainText("1 / 2");
    await expect(panel.getByRole("button")).toHaveCount(1); // hide

    const first = panel.getByRole("link", { name: /First video/ });
    const second = panel.getByRole("link", { name: /Second video/ });
    await expect(first).toHaveAttribute("aria-current", "true");
    await expect(second).not.toHaveAttribute("aria-current", "true");
    await expect(second).toHaveAttribute("href", `/watch?v=${SECOND}&list=PLTEST123`);
    // Each row names its channel and the video's view count.
    await expect(first).toContainText("Test channel · 10 views");

    // Let the first video build its player before switching: the player is
    // created once and reused, so at this point it owns a live <video> element.
    const video = page.locator("#player-container video");
    await expect(video).toHaveCount(1);
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth), {
        timeout: 60_000,
      })
      .toBeGreaterThan(0);

    await second.click();
    await expect(page).toHaveURL(new RegExp(`v=${SECOND}.*list=PLTEST123`));
    await expect(panel).toContainText("2 / 2");
    await expect(panel.getByRole("link", { name: /Second video/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(panel.getByRole("link", { name: /First video/ })).not.toHaveAttribute(
      "aria-current",
      "true",
    );

    // Switching must keep that player attached. Shaka is attached to the
    // imperatively created <video>, so a page-level remount used to leave it
    // detached: the next video played sound into a black rectangle while a
    // fresh, empty container was mounted on screen.
    await expect(video).toHaveCount(1);
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth), {
        timeout: 60_000,
      })
      .toBeGreaterThan(0);

    // The panel closes from its header and reopens from the playlist chip.
    await panel.getByRole("button", { name: "Hide playlist" }).click();
    await expect(panel).toBeHidden();
    await page.getByTestId("playlist-toggle").click();
    await expect(page.getByTestId("playlist-panel")).toBeVisible();
  });

  test("middle-clicking a playlist item opens it in a new tab with the queue", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/watch?v=${FIRST}&list=PLTEST123`);

    const panel = page.getByTestId("playlist-panel");
    const second = panel.getByRole("link", { name: /Second video/ });
    await expect(second).toBeVisible();

    const [opened] = await Promise.all([
      context.waitForEvent("page"),
      second.click({ button: "middle" }),
    ]);
    await expect(opened).toHaveURL(new RegExp(`/watch\\?v=${SECOND}&list=PLTEST123$`));
    // The current tab stays on the video it was playing.
    await expect(page).toHaveURL(new RegExp(`/watch\\?v=${FIRST}&list=PLTEST123$`));
  });

  test("switching videos stops the current one before the next one loads", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(`/watch?v=${FIRST}&list=PLTEST123`);

    const video = page.locator("#player-container video");
    await expect(video).toHaveCount(1);
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth), {
        timeout: 60_000,
      })
      .toBeGreaterThan(0);

    const paused = () => video.evaluate((element: HTMLVideoElement) => element.paused);
    if (await paused()) {
      await page.getByRole("button", { name: "Play", exact: true }).click();
    }
    await expect.poll(paused).toBe(false);

    // Hold the next video's metadata response so we can observe the old video
    // while the next one is still loading.
    await page.route(`**/api/youtube/video/${SECOND}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      await route.continue();
    });

    const panel = page.getByTestId("playlist-panel");
    await panel.getByRole("link", { name: /Second video/ }).click();
    await expect.poll(paused, { timeout: 1_500 }).toBe(true);
  });

  test("a video watched on its own has no playlist panel", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto(`/watch?v=${SECOND}`);

    await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("playlist-panel")).toHaveCount(0);
    await expect(page.getByTestId("playlist-toggle")).toHaveCount(0);
  });
});
