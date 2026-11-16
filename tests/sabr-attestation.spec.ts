import { expect, test } from "@playwright/test";
import { StreamProtectionStatus, UMPPartId } from "googlevideo/protos";

/**
 * A SABR stream can stop with `HTTP_ERROR 1002` ("SABR server sent no segment")
 * while the server is only asking for a freshly minted PO token: it answers with
 * `STREAM_PROTECTION_STATUS: 2` (attestation pending) and no media.
 *
 * Playback is real up to the first segment, which is stubbed with exactly that
 * answer; the test then expects a new token to be minted (`?refresh=1`) and the
 * request to be rebuilt with it, instead of the same stale body being retried.
 */

const VIDEO_ID = "J2aJlb-bmuM";
const REBUILT_TOKEN = "sabr-attestation-refreshed";
const REBUILT_TOKEN_BYTES = Buffer.from(REBUILT_TOKEN);

function varint(value: number): number[] {
  if (value < 128) return [value];
  if (value < 16384) return [(value & 0x3f) | 0x80, value >> 6];
  return [(value & 0x1f) | 0xc0, (value >> 5) & 0xff, value >> 13];
}

function part(type: number, payload: number[] | Uint8Array): number[] {
  const bytes = Array.from(payload);
  return [...varint(type), ...varint(bytes.length), ...bytes];
}

/** "Attestation pending, no media": the production failure's first response. */
const ATTESTATION_PENDING = Buffer.from(
  part(
    UMPPartId.STREAM_PROTECTION_STATUS,
    StreamProtectionStatus.encode({ status: 2, maxRetries: 5 }).finish(),
  ),
);

test("SABR attestation renewal rebuilds the segment request with a fresh PO token", async ({
  page,
}) => {
  test.setTimeout(180_000);

  /** Bodies of every SABR segment request the page made, in order. */
  const bodies: Buffer[] = [];
  let refreshMints = 0;

  // The initial token is minted for real (the player cannot start without it);
  // a token refresh is stubbed so the test can look for it on the wire.
  await page.route("**/api/youtube/po-token/**", (route) => {
    if (!route.request().url().includes("refresh=1")) return route.continue();
    refreshMints += 1;
    return route.fulfill({ json: { token: Buffer.from(REBUILT_TOKEN).toString("base64") } });
  });

  // Every segment request is answered with the attestation ask and no media,
  // while keeping the request body so the rebuilt one can be recognised. The
  // same proxy also carries YouTube.js's own API calls (JSON), which must pass.
  await page.route("**/api/proxy/**", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (!route.request().url().includes("googlevideo.com")) return route.continue();
    bodies.push(Buffer.from(route.request().postDataBuffer() ?? []));
    return route.fulfill({
      status: 200,
      contentType: "application/vnd.yt-ump",
      body: ATTESTATION_PENDING,
    });
  });

  await page.goto(`/watch?v=${VIDEO_ID}`);

  // A fresh token was minted after the server asked for attestation...
  await expect.poll(() => refreshMints, { timeout: 120_000 }).toBeGreaterThan(0);

  // ...and a later segment request carried it, i.e. the body was rebuilt
  // rather than resent with the stale token.
  await expect
    .poll(() => bodies.some((body) => body.includes(REBUILT_TOKEN_BYTES)), { timeout: 60_000 })
    .toBe(true);

  const stats = await page.evaluate(() => window.__yutooobPlaybackDebug?.stats?.() ?? null);
  expect(stats?.attestationRetries ?? 0).toBeGreaterThan(0);
});
