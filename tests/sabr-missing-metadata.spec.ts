import { expect, test } from "@playwright/test";

/**
 * A SABR segment request whose request metadata cannot be found used to fall
 * through to the plain HTTP path: the raw UMP body went to Shaka, whose MP4
 * index parser failed with `MP4_SIDX_WRONG_BOX_TYPE` (3004) on the first index
 * request. The report shows a 200 segment response with no SABR event after it.
 *
 * The lookup is forced to miss once by hiding the first SABR metadata entry
 * from `Map.prototype.get`; the adapter has to rebuild the request instead.
 */

const VIDEO_ID = "J2aJlb-bmuM";

test("a SABR request without metadata is rebuilt, not parsed as an index", async ({ page }) => {
  test.setTimeout(90_000);

  await page.addInitScript(() => {
    const originalGet = Map.prototype.get;
    let hidden = 0;
    Map.prototype.get = function (this: Map<unknown, unknown>, key: unknown) {
      const value = originalGet.call(this, key) as Record<string, unknown> | undefined;
      if (
        hidden < 1 &&
        typeof key === "string" &&
        value &&
        typeof value === "object" &&
        value.isSABR === true &&
        value.isUMP === true &&
        value.byteRange &&
        !value.streamInfo
      ) {
        hidden += 1;
        (window as any).__hiddenSabrMetadata = hidden;
        return undefined;
      }
      return value;
    };
  });

  await page.goto(`/watch?v=${VIDEO_ID}`);

  await expect
    .poll(() => page.evaluate(() => (window as any).__hiddenSabrMetadata ?? 0), {
      timeout: 30_000,
    })
    .toBe(1);

  const video = page.locator("video").first();
  await expect
    .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState).catch(() => 0), {
      timeout: 45_000,
    })
    .toBeGreaterThanOrEqual(1);

  const error = await page.evaluate(() => window.__yutooobPlaybackReport?.error ?? null);
  expect(error?.code ?? null).not.toBe(3004);
  expect(error).toBeNull();
});
