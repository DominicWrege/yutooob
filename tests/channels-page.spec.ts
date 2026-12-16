import { expect, test } from "@playwright/test";

const CHANNEL_A = "UCAlphaAlphaAlphaAlphaAl";
const CHANNEL_B = "UCBetaBetaBetaBetaBetaBe";
const channelSnippet = (id: string, name: string) => ({
  id,
  name,
  handle: null,
  thumbnails: [],
});

function playlist(id: string, title: string, channelId: string, channelName: string) {
  return {
    id,
    title,
    thumbnails: [],
    videoCount: 3,
    channel: channelSnippet(channelId, channelName),
  };
}

test.describe("Channels page", () => {
  test("lists subscribed channels with a playlist shelf for each", async ({ page }) => {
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
    await page.route("**/api/subscriptions", (route) =>
      route.fulfill({
        json: {
          channels: [
            {
              id: 1,
              channelId: CHANNEL_A,
              channelName: "Alpha channel",
              channelThumbnail: "/favicon-32.png",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
            {
              id: 2,
              channelId: CHANNEL_B,
              channelName: "Beta channel",
              channelThumbnail: "/favicon-32.png",
              createdAt: "2026-01-02T00:00:00.000Z",
            },
          ],
        },
      }),
    );
    await page.route("**/api/youtube/channel/*/playlists*", (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname.includes(CHANNEL_A)) {
        return route.fulfill({
          json: {
            items: [playlist("PLAlpha0001", "Alpha playlist", CHANNEL_A, "Alpha channel")],
            continuation: null,
            estimatedResults: 1,
          },
        });
      }
      return route.fulfill({
        json: {
          items: [playlist("PLBeta00001", "Beta playlist", CHANNEL_B, "Beta channel")],
          continuation: null,
          estimatedResults: 1,
        },
      });
    });

    await page.goto("/channels");

    await expect(page.getByRole("heading", { name: "Channels" })).toBeVisible();
    await expect(page.locator(`a[href="/channel/${CHANNEL_A}"]`)).toBeVisible();
    await expect(page.locator(`a[href="/channel/${CHANNEL_B}"]`)).toBeVisible();
    await expect(page.getByTestId("channel-playlist-shelf")).toHaveCount(2);
    await expect(page.getByRole("link", { name: "Alpha playlist" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Beta playlist" })).toBeVisible();
    await expect(page.locator('a[href="/playlist/PLAlpha0001"]')).toBeVisible();
    await expect(page.locator('a[href="/playlist/PLBeta00001"]')).toBeVisible();
    await expect(page.locator('img[src="/favicon-32.png"]')).toHaveCount(2);
  });

  test("fills a missing channel avatar from the channel endpoint", async ({ page }) => {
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
    await page.route("**/api/subscriptions", (route) =>
      route.fulfill({
        json: {
          channels: [
            {
              id: 1,
              channelId: CHANNEL_A,
              channelName: "Alpha channel",
              channelThumbnail: null,
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      }),
    );
    await page.route(`**/api/youtube/channel/${CHANNEL_A}`, (route) =>
      route.fulfill({
        json: {
          id: CHANNEL_A,
          name: "Alpha channel",
          handle: null,
          description: null,
          thumbnails: [{ url: "/favicon-32.png", width: 160, height: 160 }],
          banner: [],
          subscriberCount: null,
          videoCount: null,
          hasShorts: false,
          hasPlaylists: true,
        },
      }),
    );
    await page.route("**/api/youtube/channel/*/playlists*", (route) =>
      route.fulfill({ json: { items: [], continuation: null, estimatedResults: null } }),
    );

    await page.goto("/channels");

    await expect(page.locator('img[src="/favicon-32.png"]')).toBeVisible();
    await expect(page.getByRole("link", { name: /Alpha channel/ })).toBeVisible();
  });

  test("shows a prominent import action when there are no subscriptions", async ({ page }) => {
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
    await page.route("**/api/subscriptions", (route) => route.fulfill({ json: { channels: [] } }));

    await page.goto("/channels");

    await expect(page.locator('[data-slot="empty"]')).toBeVisible();
    await expect(page.getByText("No subscriptions yet")).toBeVisible();
    await expect(page.getByText("Import an OPML file", { exact: false })).toBeVisible();

    const content = page.locator('[data-slot="empty-content"]');
    const button = content.getByRole("button", { name: "Import OPML", exact: true });
    await expect(button).toBeVisible();
    const contentBox = (await content.boundingBox())!;
    const buttonBox = (await button.boundingBox())!;
    expect(buttonBox.width).toBeGreaterThan(contentBox.width - 2);
    await expect(page.locator('input[type="file"]')).toHaveCount(1);
  });

  test("Subscriptions and Channels sit right of the logo", async ({ page }) => {
    await page.goto("/subscriptions");

    const header = page.locator("header");
    const logo = header.locator('a[href="/"]').first();
    const logoBox = (await logo.boundingBox())!;
    for (const name of ["Subscriptions", "Channels"]) {
      const link = header.getByRole("link", { name, exact: true });
      const box = (await link.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(logoBox.x + logoBox.width);
    }
  });
});
