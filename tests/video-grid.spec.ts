import { expect, test, type Page } from "@playwright/test";

/**
 * The video grid sizes its rows from the width it is given: at most five 16:9
 * cards, never narrower than 280 px, and wide windows stop growing the cards at
 * 380 px, centring the five-card block so the surplus becomes margin. The search
 * response is stubbed, so this is a pure layout test.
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

interface Row {
  top: number;
  count: number;
  widths: number[];
  left: number;
  right: number;
}

/** Card boxes grouped into rows by their top edge. */
async function rows(page: Page): Promise<Row[]> {
  const boxes = await page.locator("article").evaluateAll((articles) =>
    articles.map((article) => {
      const rect = article.getBoundingClientRect();
      return {
        top: Math.round(rect.top),
        width: Math.round(rect.width * 10) / 10,
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
      };
    }),
  );

  const groups = new Map<number, typeof boxes>();
  for (const box of boxes) {
    // Cards in a row share a top edge; titles wrap differently but do not move it.
    const group = groups.get(box.top) ?? [];
    group.push(box);
    groups.set(box.top, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([top, group]) => ({
      top,
      count: group.length,
      widths: group.map((box) => box.width),
      left: Math.min(...group.map((box) => box.left)),
      right: Math.max(...group.map((box) => box.right)),
    }));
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

    // 1024 px fits three cards at the 280 px floor; 2313 px would fit more than
    // five, so the cap holds it at five.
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

    // Wide windows stop growing the cards at 380 px and centre the five-card
    // block, so the extra width becomes margin rather than bigger thumbnails.
    expect(first.widths[0]).toBeCloseTo(380, 0);
    expect(first.left).toBeCloseTo(2313 - first.right, 0);

    await page.setViewportSize({ width: 2600, height: 1300 });
    await expect.poll(async () => (await rows(page))[0]?.count, { timeout: 5_000 }).toBe(5);
    const ultrawide = (await rows(page))[0];
    expect(ultrawide.widths[0]).toBeCloseTo(380, 0);
    expect(ultrawide.left).toBeCloseTo(2600 - ultrawide.right, 0);
    expect(ultrawide.left).toBeGreaterThan(200);

    // Cards keep their 16:9 thumbnail at every size.
    const thumbnail = (await page.locator("article img").first().boundingBox())!;
    expect(thumbnail.width / thumbnail.height).toBeCloseTo(16 / 9, 1);
  });
});
