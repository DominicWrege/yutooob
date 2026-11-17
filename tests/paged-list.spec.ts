import { expect, test, type Page } from "@playwright/test";

/**
 * Pagination cursors live in the backend's memory, so they disappear whenever it
 * restarts (a deploy) or after ten idle minutes. A grid that was already on
 * screen then answers `410` to every further scroll; it used to stop there until
 * the visitor reloaded the page. The list should restart from its first page on
 * its own instead, which is what a reload would have shown.
 *
 * Everything under `/api/youtube` is stubbed, so the test never touches YouTube
 * and can hand out the dead cursor deterministically.
 */
const CHANNEL_ID = "UCStubStubStubStubStubSt";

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

const FIRST_PAGE = [video("vid00000001", "First channel video"), video("vid00000002", "Second")];
const SECOND_PAGE = [video("vid00000003", "Third channel video")];

/** Two links per card (thumbnail and title), so the counts below are doubled. */
const CARDS = "a[href^='/watch?v=']";

async function stubChannel(page: Page, fetches: { firstPage: number }): Promise<void> {
  await page.route("**/api/youtube/**", (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

    if (url.pathname.endsWith(`/channel/${CHANNEL_ID}`)) {
      return json({
        id: CHANNEL_ID,
        name: "Stub channel",
        handle: "@stub",
        description: null,
        thumbnails: [],
        banner: [],
        subscriberCount: 1000,
        videoCount: 3,
        hasShorts: false,
        hasPlaylists: false,
      });
    }

    if (url.pathname.endsWith(`/channel/${CHANNEL_ID}/videos`)) {
      const continuation = url.searchParams.get("continuation");
      if (!continuation) {
        fetches.firstPage += 1;
        return json({
          items: FIRST_PAGE,
          // The first cursor is the one a restart would have killed; the
          // replacement listing gets a cursor that still works.
          continuation: fetches.firstPage === 1 ? "expired" : "fresh",
          estimatedResults: 3,
        });
      }
      if (continuation === "expired") {
        return json({ error: "Channel cursor expired", message: "Reload the channel" }, 410);
      }
      return json({ items: SECOND_PAGE, continuation: null, estimatedResults: 3 });
    }

    return json({ items: [], continuation: null, estimatedResults: null });
  });
}

test("channel page restarts its list when the cursor is stale", async ({ page }) => {
  test.setTimeout(60_000);
  const fetches = { firstPage: 0 };
  await stubChannel(page, fetches);

  await page.goto(`/channel/${CHANNEL_ID}`);

  // The stub grid is shorter than a viewport, so the first "load more" happens
  // right away: it meets the dead cursor, the list fetches its first page again
  // and then continues from the fresh one. Without the restart the page would
  // stay at two videos.
  await expect.poll(() => page.locator(CARDS).count(), { timeout: 30_000 }).toBe(6);
  expect(fetches.firstPage).toBe(2);
  await expect(page.locator(".text-destructive")).toHaveCount(0);
});
