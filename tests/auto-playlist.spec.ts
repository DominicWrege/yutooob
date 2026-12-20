import { expect, test, type Page } from "@playwright/test";

import { channelVideosPlaylistId } from "../packages/frontend/src/lib/channel";

/**
 * When enabled, channel videos open in a transient queue: the card carries the channel's
 * video playlist (`UULF…`, YouTube's generated long-form uploads list in upload
 * order), so the watch page shows the channel queue with the clicked video
 * marked. The all-uploads `UU…` list is not used: it also holds the channel's
 * Shorts and past live streams, which would appear as queue steps.
 *
 * Everything under `/api/youtube` is stubbed, so the test never touches
 * YouTube: the assertions are about the link the channel page builds and how
 * the watch page renders that queue.
 */
const CHANNEL_ID = "UCStubStubStubStubStubSt";
const VIDEOS_ID = "UULFStubStubStubStubStubSt";
const FIRST = "J2aJlb-bmuM";
const SECOND = "dQw4w9WgXcQ";

const channelSnippet = { id: CHANNEL_ID, name: "Stub channel", handle: "@stub", thumbnails: [] };

function video(id: string, title: string) {
  return {
    id,
    title,
    description: null,
    thumbnails: [],
    channel: channelSnippet,
    duration: 100,
    viewCount: 1000,
    publishedAt: "2026-01-01T00:00:00.000Z",
    isLive: false,
  };
}

const VIDEOS = [video(FIRST, "First channel video"), video(SECOND, "Second channel video")];

async function stubYouTube(page: Page): Promise<void> {
  await page.route("**/api/youtube/**", (route) => {
    const { pathname } = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (pathname.endsWith(`/channel/${CHANNEL_ID}`)) {
      return json({
        id: CHANNEL_ID,
        name: "Stub channel",
        handle: "@stub",
        description: null,
        thumbnails: [],
        banner: [],
        subscriberCount: 1000,
        videoCount: VIDEOS.length,
        hasShorts: false,
        hasPlaylists: false,
      });
    }
    if (pathname.endsWith(`/channel/${CHANNEL_ID}/videos`)) {
      return json({ items: VIDEOS, continuation: null, estimatedResults: VIDEOS.length });
    }
    if (pathname.endsWith("/search")) {
      return json({ items: VIDEOS, continuation: null, estimatedResults: VIDEOS.length });
    }
    if (pathname.includes(`/playlist/${VIDEOS_ID}`)) {
      return json({
        playlist: {
          id: VIDEOS_ID,
          title: "Videos from Stub channel",
          description: null,
          thumbnails: [],
          videoCount: VIDEOS.length,
          viewCount: null,
          lastUpdated: null,
          channel: channelSnippet,
        },
        items: VIDEOS,
        continuation: null,
        estimatedResults: VIDEOS.length,
      });
    }
    if (pathname.includes("/video/")) {
      return json({
        ...VIDEOS.find((entry) => pathname.endsWith(`/video/${entry.id}`)),
        keywords: [],
        category: null,
        allowRatings: true,
      });
    }
    // The player cannot stream a stub; it fails into the error overlay, which
    // does not concern the queue assertions.
    if (pathname.includes("/streaming/") || pathname.includes("/po-token/")) {
      return json({ error: "stubbed" }, 404);
    }
    return json({ items: [], continuation: null, estimatedResults: null });
  });
}

test.describe("Channel auto playlist", () => {
  test.beforeEach(async ({ page }) => {
    await stubYouTube(page);
  });

  test("the queue is the long-form video playlist, not the all-uploads one", () => {
    // `UULF…` excludes Shorts and past live streams, which the Videos tab never
    // shows; the all-uploads `UU…` mirror would put them between normal videos.
    expect(channelVideosPlaylistId(CHANNEL_ID)).toBe("UULF" + CHANNEL_ID.slice(2));
    expect(channelVideosPlaylistId("not-a-channel")).toBeUndefined();
    expect(channelVideosPlaylistId(null)).toBeUndefined();
  });

  test("videos open alone by default while explicit playlists keep their queue", async ({ page }) => {
    const card = page.locator(`a[href^="/watch?v=${FIRST}"]`).first();
    await page.goto(`/channel/${CHANNEL_ID}`);
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}`);
    await page.goto("/search?q=stub");
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}`);
    await card.click();
    await expect(page.locator("h1")).toHaveText("First channel video");
    await expect(page.getByTestId("playlist-toggle")).toHaveCount(0);

    await page.goto(`/playlist/${VIDEOS_ID}`);
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}&list=${VIDEOS_ID}`);
  });

  async function enableAutoPlaylist(page: Page) {
    await page.goto("/settings");
    const toggle = page.getByLabel("Automatic channel playlists");
    await expect(toggle).not.toBeChecked();
    await toggle.check();
  }

  test("opening a video from a channel loads the channel's video queue", async ({ page }) => {
    await enableAutoPlaylist(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/channel/${CHANNEL_ID}`);

    const card = page.locator(`a[href^="/watch?v=${FIRST}"]`).first();
    await expect(card).toBeVisible();
    // The Videos tab opens a transient queue, not a bare video: the playlist
    // id rides along in the link.
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}&list=${VIDEOS_ID}`);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?v=${FIRST}&list=${VIDEOS_ID}$`));

    const panel = page.getByTestId("playlist-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: "Videos from Stub channel" })).toBeVisible();
    await expect(panel).toContainText("1 / 2");
    await expect(panel.getByRole("link", { name: /First channel video/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(panel.getByRole("link", { name: /Second channel video/ })).not.toHaveAttribute(
      "aria-current",
      "true",
    );
    // The chip names the queue and the position within it.
    const chip = page.getByTestId("playlist-toggle");
    await expect(chip).toContainText("Videos from Stub channel");
    await expect(chip).toContainText("1/2");

    // Picking another video continues in the same channel queue.
    await panel.getByRole("link", { name: /Second channel video/ }).click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?v=${SECOND}&list=${VIDEOS_ID}$`));
    await expect(panel).toContainText("2 / 2");
    await expect(panel.getByRole("link", { name: /Second channel video/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(panel.getByRole("link", { name: /First channel video/ })).not.toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("opening a video from search loads its channel's video queue", async ({ page }) => {
    await enableAutoPlaylist(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/search?q=stub");

    const card = page.locator(`a[href^="/watch?v=${FIRST}"]`).first();
    await expect(card).toBeVisible();
    // Search results mix channels, so they carry each video's own video
    // playlist rather than one playlist for the whole grid.
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}&list=${VIDEOS_ID}`);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?v=${FIRST}&list=${VIDEOS_ID}$`));
    const panel = page.getByTestId("playlist-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: "Videos from Stub channel" })).toBeVisible();
    await expect(panel).toContainText("1 / 2");
  });

  test("opening a video from the subscription feed loads its channel's video queue", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route("**/api/settings", (route) =>
      route.fulfill({ json: { settings: { player: { autoPlaylist: true } } } }),
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: {
            id: 1,
            username: "alice",
            email: "alice@example.test",
            name: "Alice Anderson",
            groups: [],
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        },
      }),
    );
    await page.route("**/api/subscriptions/feed", (route) =>
      route.fulfill({
        json: { items: VIDEOS, continuation: null, refreshing: false },
      }),
    );
    await page.route("**/api/subscriptions", (route) =>
      route.fulfill({
        json: {
          channels: [
            {
              id: 1,
              channelId: CHANNEL_ID,
              channelName: "Stub channel",
              channelThumbnail: null,
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      }),
    );

    await page.goto("/subscriptions");

    const card = page.locator(`a[href^="/watch?v=${FIRST}"]`).first();
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", `/watch?v=${FIRST}&list=${VIDEOS_ID}`);

    await card.click();
    await expect(page).toHaveURL(new RegExp(`/watch\\?v=${FIRST}&list=${VIDEOS_ID}$`));
    await expect(page.getByTestId("playlist-panel")).toContainText("1 / 2");
  });

  test("a video opened outside a channel has no queue", async ({ page }) => {
    await page.goto(`/watch?v=${FIRST}`);

    await expect(page.locator("h1")).toHaveText("First channel video");
    await expect(page.getByTestId("playlist-panel")).toHaveCount(0);
    await expect(page.getByTestId("playlist-toggle")).toHaveCount(0);
  });
});
