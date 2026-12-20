import { expect, test, type Page } from "@playwright/test";
import {
  NextRequestPolicy,
  SabrContextUpdate,
  SnackbarMessage,
  UMPPartId,
} from "googlevideo/protos";

import { INIT, MEDIA_A, MEDIA_B, part, segment, setupSabr } from "./support/sabr";

const BACKOFF_MS = 1500;

async function runWithBuffered(page: Page, bufferedAhead: number) {
  const sabr = await setupSabr(page);
  const policy = NextRequestPolicy.encode({ backoffTimeMs: BACKOFF_MS }).finish();
  return sabr.evaluate(
    async (
      { adapter, holds, send, fetchedAt, mockFetch, elapsed },
      { first, second, bufferedAhead },
    ) => {
      const bodies = [first, second];
      mockFetch(
        () =>
          new ReadableStream<Uint8Array>({
            async start(controller) {
              for (const chunk of bodies.shift() ?? []) {
                controller.enqueue(new Uint8Array(chunk));
                await new Promise((resolve) => setTimeout(resolve, 100));
              }
              controller.close();
            },
          }),
      );
      adapter.player = {
        getMediaElement: () => ({
          currentTime: 0,
          buffered: {
            length: bufferedAhead > 0 ? 1 : 0,
            start: () => 0,
            end: () => bufferedAhead,
          },
        }),
      };

      const backoffSeenByGooglevideo: number[] = [];
      let googlevideoDelay: Promise<void> | undefined;
      let finished!: () => void;
      const responseRead = new Promise<void>((resolve) => (finished = resolve));
      adapter.responseInterceptor = async ({ url }: { url: string }) => {
        const info = adapter.requestMetadataManager.getRequestMetadata(url)?.streamInfo;
        const delay = info?.nextRequestPolicy?.backoffTimeMs ?? 0;
        backoffSeenByGooglevideo.push(delay);
        if (delay) googlevideoDelay = new Promise((resolve) => setTimeout(resolve, delay));
        finished();
      };
      await send(true, 0, 11);
      await responseRead;
      const backoffAt = elapsed();
      // googlevideo waits before building the next request, even on a cache hit.
      await googlevideoDelay;
      const cached = await send(false, 24, 63);
      // Not delivered yet: this one has to go to the network.
      const fetched = await send(false, 64, 103);

      return { backoffAt, cached, fetched, fetchedAt, backoffSeenByGooglevideo, holds };
    },
    {
      first: [
        segment(1, INIT, true, 0),
        [...segment(2, MEDIA_A, false, 24), ...part(UMPPartId.NEXT_REQUEST_POLICY, policy)],
      ],
      second: [segment(3, MEDIA_B, false, 64)],
      bufferedAhead,
    },
  );
}

test("with media buffered, a backoff holds back the network but not delivered segments", async ({
  page,
}) => {
  const result = await runWithBuffered(page, 10);

  expect(result.cached.bytes).toEqual(MEDIA_A);
  expect(result.cached.at - result.backoffAt).toBeLessThan(BACKOFF_MS / 3);

  expect(result.fetched.bytes).toEqual(MEDIA_B);
  expect(result.fetchedAt).toHaveLength(2);
  expect(result.fetchedAt[1] - result.backoffAt).toBeGreaterThanOrEqual(BACKOFF_MS - 50);
  expect(result.holds).toEqual([]);

  // googlevideo no longer delays every request on its own.
  expect(result.backoffSeenByGooglevideo).toEqual([0]);
});

test("with nothing buffered, a backoff does not hold back the request the player needs", async ({
  page,
}) => {
  const result = await runWithBuffered(page, 0);

  expect(result.cached.bytes).toEqual(MEDIA_A);
  expect(result.fetched.bytes).toEqual(MEDIA_B);
  expect(result.fetchedAt).toHaveLength(2);
  expect(result.fetchedAt[1] - result.backoffAt).toBeLessThan(BACKOFF_MS / 3);
});

const STARTUP_HOLD_MS = 1000;

const policyPart = (backoffTimeMs: number) =>
  part(
    UMPPartId.NEXT_REQUEST_POLICY,
    NextRequestPolicy.encode({
      backoffTimeMs,
      playbackCookie: new Uint8Array([1, 2, 3]),
    }).finish(),
  );

const contextHold = [
  ...part(
    UMPPartId.SABR_CONTEXT_UPDATE,
    SabrContextUpdate.encode({
      type: 5,
      scope: 1 as any,
      value: new Uint8Array([1, 2, 3]),
      sendByDefault: true,
      writePolicy: 1 as any,
    }).finish(),
  ),
  ...part(UMPPartId.SNACKBAR_MESSAGE, SnackbarMessage.encode({ id: 1 }).finish()),
  ...policyPart(4000),
];

async function runStartupHold(
  page: Page,
  retry: boolean,
  mode: "normal" | "after-init" | "rebuilt" | "empty" | "short" = "normal",
) {
  const sabr = await setupSabr(page);
  return sabr.evaluate(
    async (
      { adapter, mockFetch, send, fetchedAt, elapsed, holds },
      { retry, mode, holdBody, backoffBody, mediaBody },
    ) => {
      const rebuilt = mode === "rebuilt" || mode === "empty" || mode === "short";
      const bodies = retry || rebuilt ? [holdBody] : [backoffBody, mediaBody];
      if (mode === "after-init") bodies.unshift(mediaBody);
      mockFetch(() => new Uint8Array(bodies.shift() ?? []));
      adapter.onStartupHold = (hold: unknown) => {
        holds.push(hold);
        return retry;
      };
      if (rebuilt) {
        adapter.registerResponseInterceptor(async (response: any) => {
          const info = adapter.requestMetadataManager.getRequestMetadata(response.url)?.streamInfo;
          if (!info?.sabrContextUpdate || mode === "empty") return response;
          const data = new Uint8Array(mode === "short" ? 11 : 12);
          data.set([0x1a, 0x45, 0xdf, 0xa3]);
          return { ...response, data };
        });
      }
      let rejected = null;
      let bytes: number[] = [];
      try {
        if (mode === "after-init") await send(true, 0, 11);
        const itag = rebuilt || mode === "after-init" ? 243 : 140;
        bytes = (await send(true, 0, 11, itag, rebuilt)).bytes;
      } catch (error: any) {
        rejected = { severity: error.severity, code: error.code };
      }
      return { holds, fetchedAt, rejected, bytes, elapsed: elapsed() };
    },
    {
      retry,
      mode,
      holdBody: contextHold,
      backoffBody: policyPart(STARTUP_HOLD_MS),
      mediaBody: segment(1, INIT, true, 0),
    },
  );
}

test("a startup ad hold restarts playback instead of waiting", async ({ page }) => {
  const result = await runStartupHold(page, true);

  expect(result.holds).toEqual([{ backoffMs: 4000, reason: "context-update" }]);
  expect(result.fetchedAt).toHaveLength(1);
  expect(result.elapsed).toBeLessThan(500);
  expect(result.rejected).not.toBeNull();
  expect(result.bytes).toEqual([]);
});

test("a startup backoff is waited out once retries are exhausted", async ({ page }) => {
  const result = await runStartupHold(page, false);

  expect(result.holds).toEqual([{ backoffMs: STARTUP_HOLD_MS, reason: "backoff" }]);
  expect(result.fetchedAt).toHaveLength(2);
  expect(result.elapsed).toBeGreaterThanOrEqual(STARTUP_HOLD_MS - 100);
  expect(result.rejected).toBeNull();
  expect(result.bytes).toEqual(INIT.slice(0, 12));
});

test("an init segment alone does not end startup hold recovery", async ({ page }) => {
  const result = await runStartupHold(page, true, "after-init");
  expect(result.holds).toEqual([{ backoffMs: 4000, reason: "context-update" }]);
});

test("a rebuilt init request follows the context update under its new request number", async ({
  page,
}) => {
  const result = await runStartupHold(page, false, "rebuilt");
  expect(result.rejected).toBeNull();
  expect(result.bytes.slice(0, 4)).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
});

for (const mode of ["empty", "short"] as const) {
  test(`the WebM parser never receives a follow-up with ${mode} data`, async ({ page }) => {
    const result = await runStartupHold(page, false, mode);
    expect(result.rejected).toMatchObject({ severity: 1, code: 1002 });
  });
}
