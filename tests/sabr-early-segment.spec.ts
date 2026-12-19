import { expect, test } from "@playwright/test";
import { MediaHeader, UMPPartId } from "googlevideo/protos";

/**
 * A SABR response carries the server's whole readahead, often several
 * megabytes, but Shaka asked for one segment. The adapter used to read the
 * entire response before answering, so on a remote link the first frame waited
 * for all of it; and the init and index requests Shaka sends in parallel at
 * startup each downloaded the same readahead.
 *
 * Runs the real adapter in the page against a fake, slowly streaming fetch, so
 * no request reaches YouTube.
 */

const CHUNK_DELAY_MS = 250;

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

// The init segment is the stream prefix: init range 0-11, index range 12-23.
const INIT = [...fill(12, 1), ...fill(12, 2)];
const MEDIA_A = fill(40, 3);
const MEDIA_B = fill(40, 4);

test("the requested segment is answered before the rest of the response arrives", async ({
  page,
}) => {
  // A static file: the app itself must not start and talk to YouTube.
  await page.goto("/favicon.svg");

  const result = await page.evaluate(
    async ({ chunks, delayMs }) => {
      // Vite only defines these for pages loaded through index.html.
      Object.assign(globalThis, { __APP_COMMIT__: "test", __APP_VERSION__: "test" });
      const modulePath = "/src/streaming/ShakaPlayerAdapter.ts";
      const { ShakaPlayerAdapter } = await import(/* @vite-ignore */ modulePath);

      let fetches = 0;
      window.fetch = async () => {
        fetches += 1;
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const chunk of chunks) {
              await new Promise((resolve) => setTimeout(resolve, delayMs));
              controller.enqueue(new Uint8Array(chunk));
            }
            controller.close();
          },
        });
        return new Response(body, { headers: { "content-type": "application/vnd.yt-ump" } });
      };

      const format = { itag: 140, xtags: "", contentLength: "104", mimeType: "audio/mp4" };
      const metadataMap = new Map<string, unknown>();
      const initSegments = new Map<string, Uint8Array>();
      const segments = new Map<string, Uint8Array>();
      const adapter = new ShakaPlayerAdapter() as any;
      adapter.player = {};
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
        // Like googlevideo's CacheManager, a media segment is gone once read.
        getSegment: (key: string) => {
          const data = segments.get(key);
          segments.delete(key);
          return data;
        },
        getCacheEntries: () => ({ initSegmentCache: new Map(), segmentCache: new Map() }),
      };

      const t0 = performance.now();
      const interceptorCalls: number[] = [];
      adapter.responseInterceptor = async () => {
        interceptorCalls.push(Math.round(performance.now() - t0));
      };

      let rn = 0;
      const send = async (isInit: boolean, start: number, end: number) => {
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

      // Shaka asks for the init and index ranges of a format at the same time.
      const [init, index] = await Promise.all([send(true, 0, 11), send(true, 12, 23)]);
      const mediaA = await send(false, 24, 63);
      const mediaB = await send(false, 64, 103);
      await new Promise((resolve) => setTimeout(resolve, delayMs));

      return { init, index, mediaA, mediaB, fetches, interceptorCalls };
    },
    {
      chunks: [
        segment(1, INIT, true, 0),
        segment(2, MEDIA_A, false, 24),
        segment(3, MEDIA_B, false, 64),
      ],
      delayMs: CHUNK_DELAY_MS,
    },
  );

  expect(result.init.bytes).toEqual(INIT.slice(0, 12));
  expect(result.index.bytes).toEqual(INIT.slice(12));
  expect(result.mediaA.bytes).toEqual(MEDIA_A);
  expect(result.mediaB.bytes).toEqual(MEDIA_B);

  // Each answer arrives with its own chunk, not after the last one.
  expect(result.init.at).toBeLessThan(2 * CHUNK_DELAY_MS);
  expect(result.index.at).toBeLessThan(2 * CHUNK_DELAY_MS);
  expect(result.mediaA.at).toBeLessThan(3 * CHUNK_DELAY_MS);
  expect(result.mediaB.at).toBeGreaterThanOrEqual(3 * CHUNK_DELAY_MS - 20);

  // The index request and both media requests were served by the one response.
  expect(result.fetches).toBe(1);

  // The SABR adapter saw the response once, after it was read to the end.
  expect(result.interceptorCalls).toHaveLength(1);
  expect(result.interceptorCalls[0]).toBeGreaterThanOrEqual(3 * CHUNK_DELAY_MS - 20);
});
