import { expect, test } from "@playwright/test";

import { extractDanmakuComments, parseTimestampedComment } from "../packages/frontend/src/lib/danmaku";

const VIDEO_ID = "dQw4w9WgXcQ";
const SETTINGS_STORAGE_KEY = "yutooob.settings.v1";

function comment(id: string, content: string) {
  return {
    id,
    author: {
      id: null,
      name: "Viewer",
      handle: null,
      thumbnails: [],
      isChannelOwner: false,
      isMember: false,
    },
    content,
    likeCount: 1,
    replyCount: 0,
    publishedAt: "2026-01-01T00:00:00.000Z",
    isPinned: false,
    isHearted: true,
  };
}

const COMMENTS = [
  comment("timestamped-1", "0:30 The chorus starts here"),
  comment("regular-1", "I always replay 0:30"),
  comment("timestamped-2", "1:02:03\nLater in the video"),
];

test("only comments that start with a timestamp are danmaku", () => {
  expect(parseTimestampedComment("0:30 The chorus starts here")).toEqual({
    seconds: 30,
    text: "The chorus starts here",
  });
  expect(parseTimestampedComment("1:02:03\nLater in the video")).toEqual({
    seconds: 3723,
    text: "Later in the video",
  });
  expect(parseTimestampedComment("I always replay 0:30")).toBeNull();
  expect(parseTimestampedComment("0:99 Not a timestamp")).toBeNull();
  expect(parseTimestampedComment("0:30")).toBeNull();
});

test("danmaku comments are sorted by playback time", () => {
  const items = extractDanmakuComments(COMMENTS);

  expect(items.map((item) => [item.id, item.seconds, item.text])).toEqual([
    ["timestamped-1", 30, "The chorus starts here"],
    ["timestamped-2", 3723, "Later in the video"],
  ]);
});

async function stubVideo(page: import("@playwright/test").Page): Promise<void> {
  await page.route(`**/api/youtube/video/${VIDEO_ID}`, (route) =>
    route.fulfill({
      json: {
        id: VIDEO_ID,
        title: "Never Gonna Give You Up",
        description: null,
        thumbnails: [],
        channel: {
          id: "UCuAXFkgsw1L7xaCfnd5JJOw",
          name: "Rick Astley",
          handle: null,
          thumbnails: [],
        },
        duration: 213,
        viewCount: 1000,
        publishedAt: "2009-10-25T00:00:00.000Z",
        isLive: false,
        keywords: [],
        category: null,
        allowRatings: true,
      },
    }),
  );
  await page.route("**/api/youtube/related/**", (route) =>
    route.fulfill({ json: { items: [], continuation: null, estimatedResults: 0 } }),
  );
  await page.route("**/api/youtube/comments/**", (route) =>
    route.fulfill({
      json: { items: COMMENTS, continuation: null, estimatedResults: COMMENTS.length },
    }),
  );
}

test("timestamped comments are filtered and shown as danmaku when enabled", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ comments: { danmaku: true } }));
  }, SETTINGS_STORAGE_KEY);
  await stubVideo(page);

  await page.goto(`/watch?v=${VIDEO_ID}`);

  const comments = page.getByTestId("comments");
  await expect(comments.getByRole("listitem")).toHaveCount(3);
  await expect(comments.getByRole("button", { name: "Timestamped only" })).toBeVisible();

  await comments.getByRole("button", { name: "Timestamped only" }).click();
  await expect(comments.getByRole("listitem")).toHaveCount(2);
  await expect(comments.getByRole("listitem").first()).toContainText("The chorus starts here");

  const video = page.locator("#player-container video").first();
  await expect
    .poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState), {
      timeout: 90_000,
    })
    .toBeGreaterThanOrEqual(1);

  await video.evaluate((element: HTMLVideoElement) => {
    element.currentTime = 30;
  });
  await expect(page.getByTestId("danmaku-comment")).toContainText("The chorus starts here");
});
