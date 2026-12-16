import { expect, test } from "@playwright/test";

/**
 * The watch page keeps one video element: once it scrolls out of view it is
 * pinned to the bottom-right corner, and scrolling back puts it home.
 */
const VIDEO_ID = "dQw4w9WgXcQ";

test.describe("Mini player", () => {
  test("docks once the player has scrolled away and returns when it is back", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/watch?v=${VIDEO_ID}`);
    await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole("button", { name: /^Subtitles: / })).toBeVisible();

    const shell = page.getByTestId("player-shell");
    const home = (await shell.boundingBox())!;
    expect(home.width).toBeGreaterThan(900);
    await expect(shell).not.toHaveClass(/fixed/);

    // Scrolling past the player docks it to the bottom-right corner.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(shell).toHaveClass(/fixed/, { timeout: 5_000 });

    const docked = (await shell.boundingBox())!;
    expect(docked.width).toBeLessThanOrEqual(360);
    expect(docked.x + docked.width).toBeGreaterThan(1200);
    expect(docked.y + docked.height).toBeGreaterThan(700);
    expect(docked.height).toBeLessThan(home.height);

    // The docked bar is the compact one: the wide shortcuts stand down.
    await page.mouse.move(640, 500);
    await expect(page.getByRole("button", { name: "Volume" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Quality: / })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Subtitles: / })).toHaveCount(0);

    // Scrolling back puts the player back in the page, full size.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(shell).not.toHaveClass(/fixed/, { timeout: 5_000 });
    const restored = (await shell.boundingBox())!;
    expect(restored.width).toBeCloseTo(home.width, 0);
    await expect(page.getByRole("button", { name: /^Subtitles: / })).toBeVisible();
  });
});
