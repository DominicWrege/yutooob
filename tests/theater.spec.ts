import { expect, test } from "@playwright/test";

/**
 * Layout: the standard watch page is a centred column with an active playlist
 * beside the player; theater mode gives the player the page and moves the
 * playlist under it as a horizontal strip.
 */
const FIRST = "J2aJlb-bmuM";
const SECOND = "dQw4w9WgXcQ";

function item(id: string, title: string) {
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

test.describe("Theater mode", () => {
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
          items: [item(FIRST, "First video"), item(SECOND, "Second video")],
          continuation: null,
          estimatedResults: 2,
        }),
      }),
    );
  });

  test("the playlist sits beside the player by default and below it in theater mode", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/watch?v=${FIRST}&list=PLTEST123`);
    await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
      timeout: 60_000,
    });

    const shell = page.getByTestId("player-shell");
    const panel = page.getByTestId("playlist-panel");
    const standardShell = (await shell.boundingBox())!;
    const standardPanel = (await panel.boundingBox())!;

    // Standard layout: a centred column no wider than the page, panel right.
    expect(standardShell.x).toBeGreaterThan(0);
    await expect(panel).toHaveAttribute("data-orientation", "vertical");
    expect(standardPanel.x).toBeGreaterThanOrEqual(standardShell.x + standardShell.width);
    expect(standardPanel.y).toBeCloseTo(standardShell.y, 0);

    await page.mouse.move(640, 300);
    await page.getByRole("button", { name: "Theater mode" }).click();

    // Theater: the player takes the page width and the playlist moves below it.
    await expect(panel).toHaveAttribute("data-orientation", "horizontal");
    await expect(page.getByRole("button", { name: "Exit theater mode" })).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("yutooob.theater")))
      .toBe("true");
    const theaterShell = (await shell.boundingBox())!;
    const theaterPanel = (await panel.boundingBox())!;
    expect(theaterShell.width).toBeGreaterThan(standardShell.width + 200);
    expect(theaterPanel.y).toBeGreaterThanOrEqual(theaterShell.y + theaterShell.height);
    // The whole player stays on screen, never cut off at the bottom.
    expect(theaterShell.y + theaterShell.height).toBeLessThanOrEqual(800);

    // On a wide window the player is capped by height and centred, not stretched.
    await page.setViewportSize({ width: 2000, height: 900 });
    await page.waitForTimeout(500);
    const wide = (await shell.boundingBox())!;
    expect(wide.y + wide.height).toBeLessThanOrEqual(900);
    expect(wide.height).toBeGreaterThan(780);
    expect(wide.x).toBeGreaterThan(200);
    expect(wide.width).toBeLessThan(1800);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);

    await page.mouse.move(640, 300);
    await page.getByRole("button", { name: "Exit theater mode" }).click();
    await expect(panel).toHaveAttribute("data-orientation", "vertical");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("yutooob.theater")))
      .toBe("false");
    const restored = (await shell.boundingBox())!;
    expect(restored.width).toBeCloseTo(standardShell.width, 0);
  });
});
