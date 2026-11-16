import { expect, test, type Page } from "@playwright/test";

/**
 * The video grid sizes its rows from the width it is given: at most five 16:9
 * cards, fewer when the window cannot hold five at the 280 px minimum, and a
 * sixth card wraps rather than the row growing past five. The search response is
 * stubbed, so this is a pure layout test.
 */
const VIDEO_COUNT = 8;

const VIDEOS = Array.from({ length: VIDEO_COUNT }, (_, index) => ({
  id: `grid${String(index).padStart(7, "0")}`,
  title: `Grid video ${index + 1}`,
  description: null,
  thumbnails: [],
  channel: { id: "UCGridGridGridGridGridGr", name: "Grid channel", handle: "@grid", thumbnails: [] },
  duration: 600,
  viewCount: 1000,
  publishedAt: "2026-01-01T00:00:00.000Z",
  isLive: false,
}));

/** Card boxes grouped into rows by their top edge. */
async function rows(page: Page): Promise<{ top: number; count: number; widths: number[] }[]> {
  const boxes = await page.locator("article").evaluateAll((articles) =>
    articles.map((article) => {
      const rect = article.getBoundingClientRect();
      return { top: Math.round(rect.top), width: Math.round(rect.width * 10) / 10 };
    }),
  );

  const groups = new Map<number, number[]>();
  for (const box of boxes) {
    // Cards in a row share a top edge; titles wrap differently but do not move it.
    const count = groups.get(box.top) ?? [];
    count.push(box.width);
    groups.set(box.top, count);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([top, widths]) => ({ top, count: widths.length, widths }));
}

test.describe("Video grid", () => {
  test("caps rows at five 16:9 cards and drops columns on narrow windows", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route("**/api/youtube/search**", (route) =>
      route.fulfill({
        json: { items: VIDEOS, continuation: null, estimatedResults: VIDEOS.length },
      }),
    );

    await page.goto("/search?q=grid");
    await expect(page.locator("article")).toHaveCount(VIDEO_COUNT);

    // 2313 px is the narrowest width that would fit six cards at the 280 px
    // floor; the cap keeps it at five, and the sixth card wraps to row two.
    const cases: { width: number; columns: number }[] = [
      { width: 2313, columns: 5 },
      { width: 1280, columns: 4 },
      { width: 1024, columns: 3 },
      { width: 800, columns: 2 },
      { width: 600, columns: 1 },
    ];

    for (const { width, columns } of cases) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(async () => (await rows(page))[0]?.count, { timeout: 5_000 })
        .toBe(columns);

      const [first] = await rows(page);
      // Equal tracks, not ragged ones.
      expect(Math.max(...first.widths) - Math.min(...first.widths)).toBeLessThan(1.5);
    }

    // The extra cards wrap onto further rows instead of shrinking the first one.
    await page.setViewportSize({ width: 2313, height: 1300 });
    await expect.poll(async () => (await rows(page)).length, { timeout: 5_000 }).toBe(2);
    const [first, second] = await rows(page);
    expect(first.count).toBe(5);
    expect(second.count).toBe(VIDEO_COUNT - 5);
    expect(second.top).toBeGreaterThan(first.top);

    // Cards keep their 16:9 thumbnail at every size.
    const thumbnail = (await page.locator("article img").first().boundingBox())!;
    expect(thumbnail.width / thumbnail.height).toBeCloseTo(16 / 9, 1);
  });
});
