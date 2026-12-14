import { expect, test } from "@playwright/test";

/**
 * Video cards and playlist rows are links, so a middle click opens the video in
 * a new tab without disturbing the tab that is playing.
 */
const CURRENT = "J2aJlb-bmuM";
const RECOMMENDED = "dQw4w9WgXcQ";

function video(id: string, title: string) {
  return {
    id,
    title,
    description: null,
    thumbnails: [],
    channel: { id: "UCTest", name: "Test channel", handle: null, thumbnails: [] },
    duration: 100,
    viewCount: 10,
    publishedAt: "2026-01-01T00:00:00.000Z",
    isLive: false,
  };
}

test("middle-clicking a recommended video opens it in a new tab", async ({ page, context }) => {
  await page.route("**/api/youtube/video/**", (route) =>
    route.fulfill({
      json: {
        ...video(CURRENT, "Current video"),
        keywords: [],
        category: null,
        allowRatings: true,
      },
    }),
  );
  await page.route("**/api/youtube/related/**", (route) =>
    route.fulfill({
      json: {
        items: [video(RECOMMENDED, "Recommended video")],
        continuation: null,
        estimatedResults: 1,
      },
    }),
  );
  await page.route("**/api/youtube/comments/**", (route) =>
    route.fulfill({ json: { items: [], continuation: null, estimatedResults: 0 } }),
  );
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { user: null } }));

  await page.goto(`/watch?v=${CURRENT}`);

  const card = page
    .getByTestId("related-videos")
    .locator(`a[href="/watch?v=${RECOMMENDED}"]`)
    .first();
  await expect(card).toBeVisible();

  const [opened] = await Promise.all([
    context.waitForEvent("page"),
    card.click({ button: "middle" }),
  ]);
  await expect(opened).toHaveURL(new RegExp(`/watch\\?v=${RECOMMENDED}$`));
  // The current tab stays on the video it was playing.
  await expect(page).toHaveURL(new RegExp(`/watch\\?v=${CURRENT}$`));
});
