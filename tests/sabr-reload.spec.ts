import { expect, test } from "@playwright/test";
import { ReloadPlaybackContext, UMPPartId } from "googlevideo/protos";

/**
 * The streaming server can answer a segment request with `RELOAD_PLAYER_RESPONSE`
 * and no media: it wants a new player response (streaming URL, ustreamer config)
 * before it serves anything else.
 *
 * Handing that empty answer to Shaka is what the bug report shows as
 * `MP4_SIDX_WRONG_BOX_TYPE` (3004) — the response to an `indexRange` request had
 * no `sidx` box to parse. The adapter has to reload the player response and
 * rebuild the request instead; this test stubs the reload ask for every segment
 * request and checks that playback reloads (and, when the server never serves
 * media, fails with the reload error rather than the parser error).
 */

const VIDEO_ID = "J2aJlb-bmuM";

function varint(value: number): number[] {
  if (value < 128) return [value];
  if (value < 16384) return [(value & 0x3f) | 0x80, value >> 6];
  return [(value & 0x1f) | 0xc0, (value >> 5) & 0xff, value >> 13];
}

function part(type: number, payload: number[] | Uint8Array): number[] {
  const bytes = Array.from(payload);
  return [...varint(type), ...varint(bytes.length), ...bytes];
}

/** "Reload your player response": policy only, no media. */
const RELOAD_ASK = Buffer.from(
  part(
    UMPPartId.RELOAD_PLAYER_RESPONSE,
    ReloadPlaybackContext.encode({
      reloadPlaybackParams: { token: "sabr-reload-test" },
    }).finish(),
  ),
);

test("a reload ask reloads the player instead of parsing an empty index", async ({ page }) => {
  test.setTimeout(180_000);

  // Every SABR request is answered with the reload ask. YouTube.js's own API
  // calls go through the same proxy route and must pass: the reload itself is a
  // real `/player` request.
  await page.route("**/api/proxy/**", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (!route.request().url().includes("googlevideo.com")) return route.continue();
    return route.fulfill({
      status: 200,
      contentType: "application/vnd.yt-ump",
      body: RELOAD_ASK,
    });
  });

  await page.goto(`/watch?v=${VIDEO_ID}`);

  // The adapter asked for a new player response and rebuilt the request.
  await expect
    .poll(
      () =>
        page.evaluate(() => window.__yutooobPlaybackDebug?.stats?.()?.playbackReloads ?? 0),
      { timeout: 120_000 },
    )
    .toBeGreaterThan(0);

  // The reload never produced media, so playback may still fail — but with the
  // reload named, not as an MP4 index parse error far away from the cause.
  const error = await page.evaluate(
    () =>
      window.__yutooobPlaybackReport?.error ?? null,
  );
  expect(error?.code ?? null).not.toBe(3004);
  if (error) expect(String(error.message)).toMatch(/reload/i);
});
