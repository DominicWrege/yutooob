import type { Page } from "@playwright/test";
import { MediaHeader, UMPPartId } from "googlevideo/protos";
import { CompositeBuffer, UmpWriter } from "googlevideo/ump";

export function part(type: number, data: Uint8Array) {
  const buffer = new CompositeBuffer();
  new UmpWriter(buffer).write(type, data);
  return buffer.chunks.flatMap((chunk) => Array.from(chunk));
}

export function segment(headerId: number, payload: number[], init: boolean, start: number) {
  const header = MediaHeader.encode({
    headerId,
    itag: 140,
    xtags: "",
    isInitializationSegment: init,
    segmentByteRangeStart: String(start),
    segmentLengthBytes: String(payload.length),
  }).finish();
  return [
    ...part(UMPPartId.MEDIA_HEADER, header),
    ...part(UMPPartId.MEDIA, new Uint8Array([headerId, ...payload])),
    ...part(UMPPartId.MEDIA_END, new Uint8Array([headerId])),
  ];
}

const fill = (length: number, value: number) => Array.from({ length }, () => value);
export const INIT = [...fill(12, 1), ...fill(12, 2)];
export const MEDIA_A = fill(40, 3);
export const MEDIA_B = fill(40, 4);

// Load only the adapter and googlevideo's real caches, without starting the app.
export async function setupSabr(page: Page) {
  await page.goto("/favicon.svg");
  return page.evaluateHandle(async () => {
    Object.assign(globalThis, { __APP_COMMIT__: "test", __APP_VERSION__: "test" });
    const modulePath = "/src/streaming/ShakaPlayerAdapter.ts";
    const utilsPath = "/@id/googlevideo/utils";
    const { ShakaPlayerAdapter } = await import(modulePath);
    const { CacheManager, RequestMetadataManager } = await import(utilsPath);
    const adapter = new ShakaPlayerAdapter();
    adapter.cacheManager = new CacheManager();
    adapter.requestMetadataManager = new RequestMetadataManager();
    adapter.player = { getNetworkingEngine: () => ({ registerResponseFilter() {} }) };
    const holds: unknown[] = [];
    adapter.onStartupHold = (hold: unknown) => {
      holds.push(hold);
      return false;
    };

    let rn = 0;
    const startTime = performance.now();
    const elapsed = () => Math.round(performance.now() - startTime);
    const fetchedAt: number[] = [];
    const mockFetch = (body: () => BodyInit) => {
      window.fetch = async () => {
        fetchedAt.push(elapsed());
        return new Response(body(), { headers: { "content-type": "application/vnd.yt-ump" } });
      };
    };

    const send = async (
      isInit: boolean,
      start: number,
      end: number,
      itag = 140,
      rebuild = false,
    ) => {
      const uri = "https://example.invalid/videoplayback?sabr=1&rn=" + ++rn;
      const request = { uris: [uri], method: "POST", headers: {}, retryParameters: { timeout: 0 } };
      if (rebuild) {
        adapter.requestSnapshots.set(request, { headers: {}, segment: {} });
        const url = uri.replace(/rn=\d+$/, "rn=" + ++rn);
        adapter.requestInterceptor = async () => ({ url });
      }
      adapter.requestMetadataManager.metadataMap.set(String(rn), {
        format: {
          itag,
          xtags: "",
          contentLength: "104",
          mimeType: itag === 140 ? "audio/mp4" : "video/webm",
        },
        isUMP: true,
        isSABR: true,
        isInit,
        byteRange: { start, end },
        timestamp: Date.now(),
      });
      const controller = new AbortController();
      const response = await adapter.request(
        uri,
        request,
        1,
        { method: "POST", body: new Uint8Array(1), signal: controller.signal },
        controller,
        { canceled: false, timedOut: false },
        () => {},
        () => {},
        0,
      );
      if (rebuild) await adapter.responseFilter(1, response);
      return { at: elapsed(), bytes: Array.from(new Uint8Array(response.data)) };
    };
    return { adapter, elapsed, fetchedAt, holds, mockFetch, send };
  });
}
