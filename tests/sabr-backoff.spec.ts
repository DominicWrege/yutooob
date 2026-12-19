import { expect, test, type Page } from "@playwright/test";
import { MediaHeader, NextRequestPolicy, UMPPartId } from "googlevideo/protos";

/**
 * A SABR response can ask the client to wait before its next request
 * (`NEXT_REQUEST_POLICY.backoffTimeMs`, often 4 s at startup). googlevideo
 * applied that wait to every request, before the cache was checked, so the
 * segments the same response had already delivered were held back as well and
 * the player showed a spinner for the whole backoff.
 *
 * Runs the real adapter in the page against a fake fetch; no request reaches
 * YouTube.
 */

const BACKOFF_MS = 1500;

function varint(value: number): number[] {
  if (value < 128) return [value];
  if (value < 16384) return [(value & 0x3f) | 0x80, value >> 6];
  return [(value & 0x1f) | 0xc0, (value >> 5) & 0xff, value >> 13];
}

function part(type: number, payload: number[]): number[] {
  return [...varint(type), ...varint(payload.length), ...payload];
}

function segment(headerId: number, payload: number[], init: boolean, start: number): number[] {
  const header = MediaHeader.encode({
    headerId,
    itag: 140,
    xtags: "",
    isInitializationSegment: init,
    segmentByteRangeStart: String(start),
    segmentLengthBytes: String(payload.length),
  }).finish();
  return [
    ...part(UMPPartId.MEDIA_HEADER, Array.from(header)),
    ...part(UMPPartId.MEDIA, [headerId, ...payload]),
    ...part(UMPPartId.MEDIA_END, [headerId]),
  ];
}

const fill = (length: number, value: number) => Array.from({ length }, () => value);

const INIT = [...fill(12, 1), ...fill(12, 2)];
const MEDIA_A = fill(40, 3);
const MEDIA_B = fill(40, 4);

async function runWithBuffered(page: Page, bufferedAhead: number) {
  // A static file: the app itself must not start and talk to YouTube.
  await page.goto("/favicon.svg");

  const policy = Array.from(NextRequestPolicy.encode({ backoffTimeMs: BACKOFF_MS }).finish());
  const result = await page.evaluate(
    async ({ first, second, bufferedAhead }) => {
      Object.assign(globalThis, { __APP_COMMIT__: "test", __APP_VERSION__: "test" });
      const modulePath = "/src/streaming/ShakaPlayerAdapter.ts";
      const { ShakaPlayerAdapter } = await import(/* @vite-ignore */ modulePath);

      const t0 = performance.now();
      const fetchedAt: number[] = [];
      const bodies = [first, second];
      window.fetch = async () => {
        fetchedAt.push(Math.round(performance.now() - t0));
        const chunks = bodies.shift() ?? [];
        // Streamed in chunks, as the network does: the init segment is answered
        // before the rest of the response, which carries the backoff.
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const chunk of chunks) {
              controller.enqueue(new Uint8Array(chunk));
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
            controller.close();
          },
        });
        return new Response(body, { headers: { "content-type": "application/vnd.yt-ump" } });
      };

      const format = { itag: 140, xtags: "", contentLength: "144", mimeType: "audio/mp4" };
      const metadataMap = new Map<string, any>();
      const initSegments = new Map<string, Uint8Array>();
      const segments = new Map<string, Uint8Array>();
      const adapter = new ShakaPlayerAdapter() as any;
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
      adapter.requestMetadataManager = {
        metadataMap,
        getRequestMetadata(url: string, remove = false) {
          const rn = new URL(url).searchParams.get("rn") ?? "";
          const metadata = metadataMap.get(rn);
          if (remove) metadataMap.delete(rn);
          return metadata;
        },
      };
      adapter.cacheManager = {
        setInitSegment: (key: string, data: Uint8Array) => initSegments.set(key, data),
        setSegment: (key: string, data: Uint8Array) => segments.set(key, data),
        getInitSegment: (key: string) => initSegments.get(key),
        getSegment: (key: string) => {
          const data = segments.get(key);
          segments.delete(key);
          return data;
        },
        getCacheEntries: () => ({ initSegmentCache: new Map(), segmentCache: new Map() }),
      };

      // googlevideo's interceptors: the response one turns a backoff into a
      // delay, and the request one waits for it before building any request.
      const backoffSeenByGooglevideo: number[] = [];
      let googlevideoDelay: Promise<void> | null = null;
      let finished!: () => void;
      const responseRead = new Promise<void>((resolve) => (finished = resolve));
      adapter.responseInterceptor = async (response: { url: string }) => {
        const rn = new URL(response.url).searchParams.get("rn") ?? "";
        const delayMs = metadataMap.get(rn)?.streamInfo?.nextRequestPolicy?.backoffTimeMs ?? 0;
        backoffSeenByGooglevideo.push(delayMs);
        if (delayMs > 0 && !googlevideoDelay) {
          googlevideoDelay = new Promise((resolve) =>
            setTimeout(() => {
              googlevideoDelay = null;
              resolve();
            }, delayMs),
          );
        }
        finished();
      };

      let rn = 0;
      const send = async (isInit: boolean, start: number, end: number) => {
        if (googlevideoDelay) await googlevideoDelay;
        rn += 1;
        metadataMap.set(String(rn), {
          format,
          isUMP: true,
          isSABR: true,
          isInit,
          byteRange: { start, end },
          timestamp: Date.now(),
        });
        const uri = `https://example.invalid/videoplayback?rn=${rn}`;
        const controller = new AbortController();
        const response = await adapter.request(
          uri,
          { uris: [uri], method: "POST", headers: {}, retryParameters: { timeout: 0 } },
          1,
          { method: "POST", body: new Uint8Array(1), signal: controller.signal },
          controller,
          { canceled: false, timedOut: false },
          () => {},
          () => {},
          0,
        );
        return {
          at: Math.round(performance.now() - t0),
          bytes: Array.from(new Uint8Array(response.data as ArrayBuffer)),
        };
      };

      await send(true, 0, 11);
      await responseRead;
      const backoffAt = Math.round(performance.now() - t0);
      // Delivered by the first response: answered from the cache right away.
      const cached = await send(false, 24, 63);
      // Not delivered yet: this one has to go to the network.
      const fetched = await send(false, 64, 103);

      return { backoffAt, cached, fetched, fetchedAt, backoffSeenByGooglevideo };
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
  return result;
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
