import { expect, test } from "@playwright/test";

import { chaptersFromText, resolveVideoChapters } from "../packages/frontend/src/lib/chapters";

const VIDEO_ID = "dQw4w9WgXcQ";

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
    isHearted: false,
  };
}

const nativeChapter = {
  title: "Native chapter",
  start: 0,
  end: 213,
  thumbnail: null,
};

test("a timestamp list becomes ordered chapters and drops times past the video", () => {
  const chapters = chaptersFromText(
    "Chapters:\n- 1:30 - Setup\n0:00 Intro\n3:00 - Demo\n3:33 Beyond the video",
    213,
  );

  expect(chapters).toEqual([
    { title: "Intro", start: 0, end: 90, thumbnail: null },
    { title: "Setup", start: 90, end: 180, thumbnail: null },
    { title: "Demo", start: 180, end: 213, thumbnail: null },
  ]);
});

test("a list needs at least two timestamped title lines", () => {
  expect(chaptersFromText("0:00 Introduction only", 213)).toEqual([]);
  expect(chaptersFromText("0:00\n1:30", 213)).toEqual([]);
  expect(chaptersFromText("I skip to 1:30 and 2:00", 213)).toEqual([]);
});

test("native chapters win over a description or comment list", () => {
  const chapters = resolveVideoChapters({
    native: [nativeChapter],
    description: "0:00 Description\n1:00 Setup",
    comments: [{ content: "0:00 Comment\n1:00 Setup" }],
    duration: 213,
  });

  expect(chapters).toEqual([nativeChapter]);
});

test("a description list wins over a comment list", () => {
  const chapters = resolveVideoChapters({
    native: [],
    description: "0:00 Description\n1:00 Setup",
    comments: [{ content: "0:00 Comment\n1:00 Setup" }],
    duration: 213,
  });

  expect(chapters.map((chapter) => chapter.title)).toEqual(["Description", "Setup"]);
});

test("the first top-sorted comment with a chapter list is the fallback", () => {
  const chapters = resolveVideoChapters({
    native: [],
    description: "No timestamps here",
    comments: [
      { content: "Great video!" },
      { content: "0:00 Comment\n1:00 Setup" },
    ],
    duration: 213,
  });

  expect(chapters.map((chapter) => chapter.title)).toEqual(["Comment", "Setup"]);
});

async function waitForBar(page: import("@playwright/test").Page): Promise<void> {
  await expect(page.locator("#player-container")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
    timeout: 30_000,
  });
  await page.mouse.move(640, 500);
}

async function openAndPause(page: import("@playwright/test").Page): Promise<void> {
  await page.goto(`/watch?v=${VIDEO_ID}`);
  await waitForBar(page);

  const paused = await page.evaluate(() => document.querySelector("video")?.paused ?? true);
  if (paused) await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible({
    timeout: 20_000,
  });

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Space");
  await expect
    .poll(() => page.evaluate(() => document.querySelector("video")?.paused ?? false))
    .toBe(true);
  await page.evaluate(() => {
    const video = document.querySelector("video");
    if (video) video.currentTime = 0;
  });
}

async function stubWatch(
  page: import("@playwright/test").Page,
  {
    description,
    chapters,
    comments,
  }: {
    description: string | null;
    chapters: unknown[];
    comments: unknown[];
  },
): Promise<void> {
  await page.route(`**/api/youtube/video/${VIDEO_ID}`, (route) =>
    route.fulfill({
      json: {
        id: VIDEO_ID,
        title: "Automatic chapters",
        description,
        thumbnails: [],
        channel: {
          id: "UCuAXFkgsw1L7xaCfnd5JJOw",
          name: "Test channel",
          handle: null,
          thumbnails: [],
        },
        duration: 213,
        viewCount: 1,
        publishedAt: "2026-01-01T00:00:00.000Z",
        isLive: false,
        keywords: [],
        category: null,
        allowRatings: true,
        chapters,
      },
    }),
  );
  await page.route("**/api/youtube/related/**", (route) =>
    route.fulfill({ json: { items: [], continuation: null, estimatedResults: 0 } }),
  );
  await page.route("**/api/youtube/comments/**", (route) =>
    route.fulfill({
      json: { items: comments, continuation: null, estimatedResults: comments.length },
    }),
  );
}

test("a description timestamp list provides chapter names without native chapters", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await stubWatch(page, {
    description: "Chapters:\n0:00 Description intro\n1:30 - Setup\n3:00 Demo",
    chapters: [],
    comments: [comment("comment-1", "0:00 Comment intro\n1:30 Comment setup")],
  });
  await openAndPause(page);

  const label = page.getByTestId("player-chapter");
  await expect(label).toContainText("Chapter 1 of 3");
  await expect(label).toContainText("Description intro");

  await label.click();
  const dialog = page.getByRole("dialog", { name: "Chapters" });
  await expect(dialog).toContainText("3 chapters");
  await expect(dialog).toContainText("Description intro");
  await expect(dialog).toContainText("Demo");
  await expect(dialog.locator("img")).toHaveCount(0);
});

test("the top comment timestamp list provides chapters when the description has none", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await stubWatch(page, {
    description: "No chapter timestamps in this description.",
    chapters: [],
    comments: [
      comment("comment-1", "Chapters:\n0:00 Comment intro\n1:30 - Comment setup\n3:00 Demo"),
    ],
  });
  await openAndPause(page);

  const label = page.getByTestId("player-chapter");
  await expect(label).toContainText("Chapter 1 of 3", { timeout: 15_000 });
  await expect(label).toContainText("Comment intro");

  await label.click();
  const dialog = page.getByRole("dialog", { name: "Chapters" });
  await expect(dialog).toContainText("Comment setup");
  await expect(dialog.locator("img")).toHaveCount(0);
});
