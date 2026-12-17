import { expect, test } from "@playwright/test";

import { playbackUnavailableMessage } from "../packages/frontend/src/lib/playbackAvailability";

test("a YouTube bot check is reported with its real reason", () => {
  expect(
    playbackUnavailableMessage({
      status: "LOGIN_REQUIRED",
      reason: "Sign in to confirm you’re not a bot",
    }),
  ).toBe(
    'YouTube is blocking playback with a bot check: "Sign in to confirm you’re not a bot". Try again later or from a different network.',
  );
});

test("other non-playable responses keep their status and reason", () => {
  expect(
    playbackUnavailableMessage({
      status: "LOGIN_REQUIRED",
      reason: "Sign in to confirm your age.",
    }),
  ).toBe("YouTube refused playback (LOGIN_REQUIRED): Sign in to confirm your age.");
  expect(playbackUnavailableMessage({ status: "UNPLAYABLE" })).toBe(
    "YouTube refused playback (UNPLAYABLE).",
  );
});

test("a playable response has no refusal message", () => {
  expect(playbackUnavailableMessage({ status: "OK", reason: "" })).toBeNull();
  expect(playbackUnavailableMessage(undefined)).toBeNull();
});
