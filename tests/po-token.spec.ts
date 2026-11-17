import { expect, test } from "@playwright/test";

import {
  ATTESTED_INTEGRITY_TOKEN_BYTES,
  integrityTokenByteLength,
  isAttestedIntegrityToken,
} from "../packages/backend/src/services/poToken";

/**
 * The Web Anti-Abuse API answers `GenerateIT` with two integrity token
 * variants. Only the attested one (66 bytes) yields PO tokens the streaming
 * server accepts; the other (68 bytes) produces tokens that are treated as a
 * cold start, so playback dies at the server's 1–2 MB budget with
 * `streamProtectionStatus: 2`. The backend tells them apart by length and
 * retries with a fresh BotGuard VM, which is what these helpers are for.
 */

/** A websafe base64url string of `bytes` bytes, padded like the API's output. */
function websafeToken(bytes: number): string {
  return Buffer.from(Uint8Array.from({ length: bytes }, (_, index) => index & 0xff)).toString(
    "base64url",
  );
}

test("the attested variant is 66 bytes", () => {
  expect(ATTESTED_INTEGRITY_TOKEN_BYTES).toBe(66);
});

test("an attested integrity token is recognised by its decoded length", () => {
  expect(isAttestedIntegrityToken(websafeToken(66))).toBe(true);
});

test("the 68-byte variant is not attested", () => {
  // The regression: both variants base64-encode fine and both mint a token, so
  // only the byte length tells the accepted one from the refused one.
  expect(isAttestedIntegrityToken(websafeToken(68))).toBe(false);
  expect(integrityTokenByteLength(websafeToken(68))).toBe(68);
});

test("unexpected lengths are not attested", () => {
  // e.g. the shorter token a non-watch-page challenge produces, which the
  // streaming server always treats as a cold start.
  for (const bytes of [0, 12, 62, 65, 67, 84]) {
    expect(isAttestedIntegrityToken(websafeToken(bytes))).toBe(false);
  }
});
