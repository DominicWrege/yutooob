import { expect, test, type Page } from "@playwright/test";

/**
 * Resuming playback. The saved position is stubbed, because reproducing a
 * half-watched video means playing one for real: the player is real, the
 * progress endpoint is not.
 */
const VIDEO_ID = "dQw4w9WgXcQ";
const SAVED_AT = 45;
const SAVED_DURATION = 205;

const currentTime = (page: Page) =>
  page.evaluate(
    () => (document.querySelector("video") as HTMLVideoElement | null)?.currentTime ?? -1,
  );

interface Stub {
  /** Positions of every save the page sent. */
  saves: number[];
}

async function stubProgress(
  page: Page,
  saved: { positionSeconds: number; durationSeconds: number } | null,
): Promise<Stub> {
  const stub: Stub = { saves: [] };

  await page.route("**/api/progress/**", (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: {
          progress: saved ? { ...saved, updatedAt: "2026-01-01T00:00:00.000Z" } : null,
        },
      });
    }
    stub.saves.push((route.request().postDataJSON() as { position: number }).position);
    return route.fulfill({ json: { progress: null } });
  });

  return stub;
}

test.describe("Resume playback", () => {
  test("a saved position is restored, and can be started over", async ({ page }) => {
    test.setTimeout(120_000);
    const stub = await stubProgress(page, {
      positionSeconds: SAVED_AT,
      durationSeconds: SAVED_DURATION,
    });

    await page.goto(`/watch?v=${VIDEO_ID}`);
    await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
      timeout: 45_000,
    });

    // The seek lands after the player is ready, and says where it went.
    await expect(page.getByText("Resumed at 0:45")).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(SAVED_AT - 2);

    // Pausing writes the position, so a reload would resume from here.
    await page.keyboard.press("Space");
    await expect.poll(() => stub.saves.length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(Math.max(...stub.saves)).toBeGreaterThan(SAVED_AT - 2);

    // "Start over" rewinds to the beginning from the toast.
    await page.getByRole("button", { name: "Start over" }).click();
    await expect.poll(() => currentTime(page), { timeout: 10_000 }).toBeLessThan(8);
  });

  test("a video without a saved position starts at the beginning", async ({ page }) => {
    test.setTimeout(120_000);
    await stubProgress(page, null);

    await page.goto(`/watch?v=${VIDEO_ID}`);
    await expect(page.getByRole("button", { name: "Player settings" })).toBeVisible({
      timeout: 45_000,
    });

    await expect(page.getByText(/Resumed at/)).toHaveCount(0);
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThanOrEqual(0);
    expect(await currentTime(page)).toBeLessThan(10);
  });
});
