import { expect, test } from "@playwright/test";

import { classifySabrEmptyResponse } from "../packages/frontend/src/streaming/sabrProtection";

/**
 * A SABR response that carries no media is not simply "empty": the policy part
 * that came with it says what the client has to do next. Getting this wrong is
 * how playback used to die with `HTTP_ERROR 1002` while the server was only
 * asking for a freshly minted PO token (`STREAM_PROTECTION_STATUS: 2`).
 */

/** Everything absent: no policy part at all. */
const PLAIN = {
  serverError: false,
  isSabr: true,
  protectionStatus: null,
  redirect: false,
  contextUpdate: false,
  reloadPlaybackContext: false,
  backoffMs: null,
};

test("attestation pending (2) asks for a new PO token instead of a plain retry", () => {
  // The regression: status 2 used to fall through to "empty response", the
  // adapter resent the same stale token and Shaka turned it into code 1002.
  expect(classifySabrEmptyResponse({ ...PLAIN, protectionStatus: 2 })).toEqual({
    kind: "attestation",
    status: 2,
  });
});

test("attestation rejected (3) also renews the token", () => {
  expect(classifySabrEmptyResponse({ ...PLAIN, protectionStatus: 3 })).toEqual({
    kind: "attestation",
    status: 3,
  });
});

test("a redirect or context update is followed up before attestation is considered", () => {
  // The SABR adapter's response interceptor follows these itself; a context
  // update can be the first step of a re-attestation, so it must not be
  // swallowed by the token refresh.
  expect(
    classifySabrEmptyResponse({
      ...PLAIN,
      protectionStatus: 3,
      contextUpdate: true,
    }),
  ).toEqual({ kind: "context-update" });

  expect(classifySabrEmptyResponse({ ...PLAIN, redirect: true })).toEqual({
    kind: "redirect",
  });
});

test("a reload ask is not a redirect: it needs a new player response", () => {
  // The regression behind Shaka 3004 (MP4_SIDX_WRONG_BOX_TYPE): a
  // RELOAD_PLAYER_RESPONSE was handed to Shaka as an empty response, and its
  // index parser threw instead of the adapter reloading and retrying.
  expect(classifySabrEmptyResponse({ ...PLAIN, reloadPlaybackContext: true })).toEqual({
    kind: "reload",
  });
});

test("a reload ask outranks attestation and backoff", () => {
  // The server can attach both while it waits for the client to rebuild the
  // session; reloading is what it is actually asking for.
  expect(
    classifySabrEmptyResponse({
      ...PLAIN,
      protectionStatus: 2,
      backoffMs: 2000,
      reloadPlaybackContext: true,
    }),
  ).toEqual({ kind: "reload" });
});

test("plain UMP requests have no redirect/context/reload follow-up", () => {
  // `isSABR: false` downloads never ask the SABR adapter to follow up.
  for (const policy of [{ contextUpdate: true }, { redirect: true }, { reloadPlaybackContext: true }]) {
    expect(classifySabrEmptyResponse({ ...PLAIN, isSabr: false, ...policy })).toEqual({
      kind: "empty",
    });
  }
});

test("a backoff policy asks for the same request later", () => {
  expect(classifySabrEmptyResponse({ ...PLAIN, backoffMs: 2000 })).toEqual({
    kind: "backoff",
    delayMs: 2000,
  });
});

test("attestation keeps the server's backoff delay for the retry", () => {
  // Both parts can arrive together: mint a new token *and* wait before asking.
  expect(classifySabrEmptyResponse({ ...PLAIN, protectionStatus: 2, backoffMs: 1500 })).toEqual({
    kind: "attestation",
    status: 2,
    delayMs: 1500,
  });
});

test("a SABR error fails the request, not the token refresh", () => {
  expect(classifySabrEmptyResponse({ ...PLAIN, serverError: true })).toEqual({
    kind: "server-error",
  });
});

test("a healthy status with no media and no policy is a plain empty response", () => {
  expect(classifySabrEmptyResponse({ ...PLAIN, protectionStatus: 1 })).toEqual({ kind: "empty" });
  expect(classifySabrEmptyResponse(PLAIN)).toEqual({ kind: "empty" });
});
