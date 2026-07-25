import type { SabrPlayerAdapter } from "googlevideo/sabr-streaming-adapter";
import type { SabrFormat } from "googlevideo/shared-types";
import type { CacheManager } from "googlevideo/utils";
import { SabrUmpProcessor } from "googlevideo/sabr-streaming-adapter";
import shaka from "shaka-player/dist/shaka-player.compiled";

type RequestFilter = (request: any) => any;
type ResponseFilter = (response: any) => any;

const PROXY_BASE = "/api/proxy";

function proxyUrl(originalUrl: string): string {
  const u = new URL(originalUrl);
  return `${PROXY_BASE}${u.pathname}${u.search}&__host=${u.host}`;
}

const dummySegment: any = {
  getStartTime: () => null,
  isInit: () => false,
};

function toArrayBuffer(data: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (data instanceof ArrayBuffer) return data;
  const buf = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  return buf as ArrayBuffer;
}

export class ShakaPlayerAdapter implements SabrPlayerAdapter {
  private player!: shaka.Player;
  private requestFilters: RequestFilter[] = [];
  private responseFilters: ResponseFilter[] = [];

  initialize(_player: any, _metadataManager: any, _cache: CacheManager | null): void {
    this.player = _player;
    (this as any)._metadata = _metadataManager;
    (this as any)._cache = _cache;

    const netEngine = this.player.getNetworkingEngine()!;
    const handler = this.makeSchemeHandler();
    (netEngine as any).registerScheme("http", handler);
    (netEngine as any).registerScheme("https", handler);
  }

  private makeSchemeHandler(): any {
    return (
      uri: string,
      request: shaka.extern.Request,
      _requestType: number,
    ): shaka.extern.IAbortableOperation<shaka.extern.Response> => {
      const abortController = new AbortController();
      const headers: Record<string, string> = {};
      if (request.headers) {
        for (const [k, v] of Object.entries(request.headers)) headers[k] = v as string;
      }

      const req: any = {
        url: uri,
        method: request.method ?? "GET",
        headers,
        body: request.body,
        segment: dummySegment,
      };

      const promise = (async () => {
        for (const filter of this.requestFilters) {
          const result = await filter(req);
          if (!result) throw new Error("Request aborted by filter");
          Object.assign(req, result);
        }

        const fetchUrl = req.url.includes("googlevideo.com") ? proxyUrl(req.url) : req.url;

        const response = await fetch(fetchUrl, {
          method: req.method,
          headers: req.headers,
          body: req.body ?? undefined,
          signal: abortController.signal,
        });

        let data: ArrayBuffer = new ArrayBuffer(0);
        const contentType = response.headers.get("content-type") || "";

        if (contentType.includes("application/vnd.yt-ump")) {
          const metadata = (this as any)._metadata;
          const cache = (this as any)._cache;
          const processor = new SabrUmpProcessor(metadata, cache);
          if (response.body) {
            const reader = response.body.getReader();
            try {
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const result = await processor.processChunk(value as Uint8Array);
                if (result && result.done && result.data) {
                  reader.cancel();
                  data = toArrayBuffer(result.data);
                  break;
                }
              }
            } finally {
              reader.releaseLock();
            }
          } else {
            const buf = await response.arrayBuffer();
            const result = await processor.processChunk(new Uint8Array(buf));
            if (result?.data) data = toArrayBuffer(result.data);
            else data = buf;
          }
        } else {
          data = await response.arrayBuffer();
        }

        let resp: any = {
          url: response.url,
          method: req.method,
          headers: Object.fromEntries(response.headers.entries()),
          data,
          makeRequest: async (url: string, hdrs: Record<string, string>) => {
            const r = await fetch(proxyUrl(url), { headers: hdrs });
            const d = await r.arrayBuffer();
            return {
              url: r.url,
              method: "GET",
              headers: Object.fromEntries(r.headers.entries()),
              data: d,
            };
          },
        };

        for (const filter of this.responseFilters) {
          const result = await filter(resp);
          if (!result) throw new Error("Response aborted by filter");
          resp = result;
        }

        return {
          uri: resp.url,
          originalUri: req.url,
          data: resp.data,
          status: 200,
          headers: resp.headers,
          timeMs: 0,
          fromCache: false,
        } as shaka.extern.Response;
      })();

      return new (shaka as any).util.AbortableOperation(promise, abortController);
    };
  }

  getPlayerTime(): number {
    return (this.player.getMediaElement() as HTMLVideoElement).currentTime;
  }
  getPlaybackRate(): number {
    return this.player.getPlaybackRate();
  }

  getBandwidthEstimate(): number {
    try {
      return this.player.getStats()?.estimatedBandwidth ?? 1_000_000;
    } catch {
      return 1_000_000;
    }
  }

  getActiveTrackFormats(
    _activeFormat: SabrFormat,
    sabrFormats: SabrFormat[],
  ): { audioFormat?: SabrFormat; videoFormat?: SabrFormat } {
    try {
      const tracks = this.player.getVariantTracks();
      const activeTrack = tracks.find((t) => t.active);
      if (!activeTrack) return {};
      const audioFormat = sabrFormats.find((f: any) => f.itag === activeTrack.audioId);
      const videoFormat = sabrFormats.find((f: any) => f.itag === activeTrack.videoId);
      return { audioFormat, videoFormat };
    } catch {
      return {};
    }
  }

  registerRequestInterceptor(filter: any): void {
    this.requestFilters.push(filter);
  }
  registerResponseInterceptor(filter: any): void {
    this.responseFilters.push(filter);
  }

  dispose(): void {
    try {
      const netEngine = this.player.getNetworkingEngine();
      if (netEngine) {
        (netEngine as any).registerScheme("http", () => {
          throw new Error("disposed");
        });
        (netEngine as any).registerScheme("https", () => {
          throw new Error("disposed");
        });
      }
    } catch {
      /* already disposed */
    }
  }
}
