/**
 * Shaka Player adapter for googlevideo's SABR streaming adapter.
 *
 * Derived from kira's `src/streaming/ShakaPlayerAdapter.ts`
 * (https://github.com/LuanRT/kira — MIT, Copyright (c) 2025 LuanRT) and
 * substantially reworked since: every segment a UMP response carries is drained
 * and cached, init/index requests are told apart from media, partial cache
 * entries are refused, and PO-token rejection and playback statistics are
 * reported. See NOTICE.md.
 */
import shaka from "shaka-player/dist/shaka-player.compiled";

import {
  createSegmentCacheKey,
  createSegmentCacheKeyFromMetadata,
  getUniqueFormatId,
  type CacheManager,
  type RequestMetadataManager,
} from "googlevideo/utils";

import type { SabrFormat } from "googlevideo/shared-types";

import {
  SabrUmpProcessor,
  type RequestFilter,
  type ResponseFilter,
  type SabrPlayerAdapter,
  type SabrRequestMetadata,
} from "googlevideo/sabr-streaming-adapter";

import { playbackDiagnostics } from "@/diagnostics/playbackDiagnostics";

import { selectSabrSegment, type SabrSegment } from "./sabrSegments";

import {
  asMap,
  checkExtension,
  createRecoverableError,
  getInjectedProxyFunction,
  headersToGenericObject,
  makeResponse,
} from "@/utils/helpers";

/**
 * googlevideo 5 no longer exports `isGoogleVideoURL`, so keep a local copy of
 * the v4 implementation. It deliberately matches by path/query rather than
 * hostname so that `sabr://` URIs and already-proxied URLs
 * (`/api/proxy/videoplayback?...&sabr=1`) still count as googlevideo requests.
 */
function isGoogleVideoURL(url: string): boolean {
  if (url.startsWith("sabr://")) return true;

  const [urlPart, queryPart = ""] = url.split("?");

  if (urlPart.endsWith("/videoplayback")) {
    const params = new URLSearchParams(queryPart);
    return (
      params.get("source") === "youtube" ||
      params.has("sabr") ||
      params.has("lsig") ||
      params.has("expire")
    );
  }

  if (urlPart.includes("/videoplayback/")) {
    const pathParts = urlPart.split("/");
    return ["videoplayback", "sabr", "lsig", "expire"].some((part) => pathParts.includes(part));
  }

  return false;
}

/** Human-readable name for a Shaka request type, for the playback report. */
function requestTypeName(requestType: shaka.net.NetworkingEngine.RequestType): string {
  for (const [name, value] of Object.entries(shaka.net.NetworkingEngine.RequestType)) {
    if (value === requestType) return name.toLowerCase();
  }
  return String(requestType);
}

/**
 * Maximum number of times a SABR request is resent after the server asks for a
 * backoff. Protected streams answer the first requests with policy only, then
 * serve media once the playback session has been established.
 */
const MAX_BACKOFF_ATTEMPTS = 4;

/** The SABR server asked us to retry this request after a pause. */
class SabrBackoff extends Error {
  constructor(readonly delayMs: number) {
    super("SABR server asked for a backoff");
  }
}

/**
 * The response carried no segment for the request. That is not a transport
 * failure: it is how the SABR server says "nothing for you right now".
 */
class SabrEmptyResponse extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Counters for the playback report; they explain SABR oddities after the fact. */
export interface ShakaPlayerAdapterStats {
  /** Segments answered from the cache instead of the network. */
  segmentsFromCache: number;
  /** Extra segments from a multi-segment response, kept for later requests. */
  segmentsStored: number;
  /** Responses that carried no segment for the request. */
  emptyResponses: number;
  /** Times a server-requested backoff delayed a retry. */
  backoffRetries: number;
  /** Bytes currently held in the segment cache. */
  cacheBytes: number;
}

interface ShakaResponseArgs {
  uri: string;
  request: shaka.extern.Request;
  requestType: shaka.net.NetworkingEngine.RequestType;
  response: Response;
  arrayBuffer?: Uint8Array | ArrayBuffer;
}

export class ShakaPlayerAdapter implements SabrPlayerAdapter {
  protected player: shaka.Player | null = null;
  private requestMetadataManager?: RequestMetadataManager;
  private cacheManager?: CacheManager;
  private abortController?: AbortController;

  /**
   * Called when the server rejects the playback attestation. The owner renews
   * the PO token so the next request carries one the server accepts.
   */
  public onPoTokenRejected?: () => void;

  private readonly stats = {
    segmentsFromCache: 0,
    segmentsStored: 0,
    emptyResponses: 0,
    backoffRetries: 0,
  };

  private requestFilter?: (
    type: shaka.net.NetworkingEngine.RequestType,
    request: shaka.extern.Request,
    context?: shaka.extern.RequestContext,
  ) => Promise<void>;
  private responseFilter?: (
    type: shaka.net.NetworkingEngine.RequestType,
    response: shaka.extern.Response,
    context?: shaka.extern.RequestContext,
  ) => Promise<void>;

  public initialize(
    player: shaka.Player,
    requestMetadataManager: RequestMetadataManager,
    cacheManager: CacheManager,
  ): void {
    this.player = player;
    this.requestMetadataManager = requestMetadataManager;
    this.cacheManager = cacheManager;

    const networkingEngine = shaka.net.NetworkingEngine;
    const schemes = ["http", "https"];

    if (!shaka.net.HttpFetchPlugin.isSupported())
      throw new Error("The Fetch API is not supported in this browser.");

    schemes.forEach((scheme) => {
      networkingEngine.registerScheme(
        scheme,
        this.parseRequest.bind(this),
        networkingEngine.PluginPriority.PREFERRED,
      );
    });
  }

  private parseRequest(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    config: shaka.extern.SchemePluginConfig,
  ): shaka.extern.IAbortableOperation<shaka.extern.Response> {
    const headers = new Headers();
    asMap(request.headers).forEach((value, key) => {
      headers.append(key as string, value);
    });

    const controller = new AbortController();
    this.abortController = controller;

    const init: RequestInit = {
      body: (request.body as any) || undefined,
      headers,
      method: request.method,
      signal: this.abortController.signal,
      credentials: request.allowCrossSiteCredentials ? "include" : undefined,
      ...(request.body ? { duplex: "half" } : {}),
    } as RequestInit;

    const abortStatus = { canceled: false, timedOut: false };

    const minBytes = config.minBytesForProgressEvents || 0;

    const pendingRequest = this.request(
      uri,
      request,
      requestType,
      init,
      controller,
      abortStatus,
      progressUpdated,
      headersReceived,
      minBytes,
    );

    const operation = new shaka.util.AbortableOperation(pendingRequest, () => {
      abortStatus.canceled = true;
      controller.abort();
      return Promise.resolve();
    });

    const timeoutMs = request.retryParameters.timeout;
    if (timeoutMs) {
      const timer = new shaka.util.Timer(() => {
        abortStatus.timedOut = true;
        controller.abort();
        console.warn("[ShakaPlayerAdapter]", "Request aborted due to timeout:", uri, requestType);
      });
      timer.tickAfter(timeoutMs / 1000);
      operation.finally(() => timer.stop());
    }

    return operation;
  }

  private async handleCachedRequest(
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    requestType: shaka.net.NetworkingEngine.RequestType,
  ): Promise<shaka.extern.Response | null> {
    if (!requestMetadata.byteRange || !this.cacheManager) {
      return null;
    }

    const segmentKey = createSegmentCacheKeyFromMetadata(requestMetadata);

    let arrayBuffer = (
      requestMetadata.isInit
        ? this.cacheManager.getInitSegment(segmentKey)
        : this.cacheManager.getSegment(segmentKey)
    )?.buffer as ArrayBuffer;

    if (!arrayBuffer?.byteLength) {
      return null;
    }

    if (requestMetadata.isInit) {
      // The cached entry is the whole stream prefix, which both `init_range`
      // and `index_range` requests slice. A prefix that does not reach the
      // requested range cannot answer this request; asking the network beats
      // handing Shaka a truncated buffer (its MP4 index parser throws 3004).
      if (
        !requestMetadata.byteRange ||
        arrayBuffer.byteLength < requestMetadata.byteRange.end + 1
      ) {
        return null;
      }
      arrayBuffer = arrayBuffer.slice(
        requestMetadata.byteRange.start,
        requestMetadata.byteRange.end + 1,
      );
    }

    if (!arrayBuffer.byteLength) {
      return null;
    }

    // A media entry has to be big enough for the range it is keyed by. A short
    // entry means the wrong bytes were stored (or the range belongs to another
    // rendition); asking the network beats appending garbage.
    if (!requestMetadata.isInit && requestMetadata.byteRange) {
      const expected = requestMetadata.byteRange.end - requestMetadata.byteRange.start + 1;
      // Tolerate a little rounding between the segment index and the server's
      // own byte count, but not a slice of some other segment.
      if (arrayBuffer.byteLength < expected * 0.9) {
        return null;
      }
    }

    const headers = {
      "content-type": requestMetadata.format?.mimeType?.split(";")[0] || "",
      "content-length": arrayBuffer.byteLength.toString(),
      "x-shaka-from-cache": "true",
    };

    headersReceived(headers);
    progressUpdated(0, arrayBuffer.byteLength, 0);

    this.stats.segmentsFromCache += 1;
    playbackDiagnostics.noteSabrStatus("segment-cached", {
      url: uri,
      isInit: !!requestMetadata.isInit,
      bytes: arrayBuffer.byteLength,
      segment: requestMetadata.byteRange
        ? { start: requestMetadata.byteRange.start, end: requestMetadata.byteRange.end }
        : null,
    });

    return makeResponse(headers, arrayBuffer, 200, uri, uri, request, requestType);
  }

  /**
   * Read a SABR/UMP response and return the segment the player asked for.
   *
   * A response can carry several complete segments (the server fills its
   * readahead budget), and only one of them can be returned to Shaka. The rest
   * are cached so the following segment requests are answered locally: the
   * streaming server considers them delivered and would otherwise reply with a
   * policy-only response that carries no media at all.
   */
  private async handleUmpResponse(
    response: Response,
    requestMetadata: SabrRequestMetadata,
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    progressUpdated: shaka.extern.ProgressUpdated,
    abortController: AbortController,
    minBytes: number,
  ): Promise<shaka.extern.Response> {
    const sabrUmpReader = new SabrUmpProcessor(requestMetadata, this.cacheManager);
    const segments: SabrSegment[] = [];

    /** Drain the terminal parts the processor produced for the last chunk. */
    const collectSegments = () => {
      for (const terminal of sabrUmpReader.takeResults()) {
        const { result, mediaHeader } = terminal;
        if (!result.data?.byteLength || !mediaHeader) continue;
        segments.push({ data: result.data, mediaHeader });
      }
    };

    let loaded = 0;
    let reportedBytes = 0;
    let reportedAt = Date.now();
    const reportProgress = (force: boolean) => {
      const now = Date.now();
      const chunkSize = loaded - reportedBytes;
      if (!force && chunkSize < minBytes && now - reportedAt < 100) return;
      try {
        progressUpdated(now - reportedAt, chunkSize, 0);
      } catch {
        /* progress reporting is best effort */
      }
      reportedBytes = loaded;
      reportedAt = now;
    };

    try {
      if (!response.body) {
        const buffer = new Uint8Array(await response.arrayBuffer());
        loaded += buffer.byteLength;
        await sabrUmpReader.processChunk(buffer);
        collectSegments();
      } else {
        const reader = response.body.getReader();
        while (!abortController.signal.aborted) {
          let readObj: ReadableStreamReadResult<Uint8Array>;
          try {
            readObj = await reader.read();
          } catch {
            // Aborting the request while reading surfaces as a read error.
            break;
          }

          const { value, done } = readObj;
          if (done) break;
          if (!value?.byteLength) continue;

          loaded += value.byteLength;
          await sabrUmpReader.processChunk(value);
          collectSegments();
          reportProgress(false);
        }
        reportProgress(true);
        try {
          reader.releaseLock();
        } catch {
          /* the stream may already be closed or errored */
        }
      }
    } finally {
      sabrUmpReader.dispose();
    }

    const selection = selectSabrSegment(requestMetadata, segments);
    for (const extra of selection.extras) {
      this.cacheSegment(requestMetadata, extra);
    }
    // The delivered segment is worth keeping too: an ABR switch or a seek back
    // can ask for the same range again, and the server will not resend it.
    if (selection.data && selection.mediaHeader) {
      this.cacheSegment(requestMetadata, {
        data: selection.data,
        mediaHeader: selection.mediaHeader,
      });
    }

    if (selection.data?.byteLength) {
      playbackDiagnostics.noteSabrStatus("segment", {
        ...this.describeSabrStatus(uri, requestMetadata),
        bytes: selection.data.byteLength,
        segment: selection.mediaHeader
          ? {
              number: selection.mediaHeader.segmentNum ?? null,
              start: selection.mediaHeader.segmentByteRangeStart ?? null,
              length: selection.mediaHeader.segmentLengthBytes ?? null,
              init: !!selection.mediaHeader.isInitializationSegment,
            }
          : null,
      });
      return this.createShakaResponse({
        uri,
        request,
        requestType,
        response,
        arrayBuffer: selection.data,
      });
    }

    // Nothing in the response answers the request. Some of those cases are
    // protocol bookkeeping the response interceptor has to follow up on.
    const streamInfo = requestMetadata.streamInfo;

    if (
      requestMetadata.error ||
      (streamInfo?.streamProtectionStatus?.status === 3 && !streamInfo?.sabrContextUpdate)
    ) {
      playbackDiagnostics.noteSabrStatus(
        "server-error",
        this.describeSabrStatus(uri, requestMetadata),
      );
      if (streamInfo?.streamProtectionStatus?.status === 3) this.onPoTokenRejected?.();
      throw createRecoverableError("Server streaming error", requestMetadata);
    }

    if (
      requestMetadata.isSABR &&
      (streamInfo?.redirect || streamInfo?.sabrContextUpdate || streamInfo?.reloadPlaybackContext)
    ) {
      playbackDiagnostics.noteSabrStatus(
        "redirect-or-context",
        this.describeSabrStatus(uri, requestMetadata),
      );
      return this.createShakaResponse({
        uri,
        request,
        requestType,
        response,
        arrayBuffer: undefined,
      });
    }

    this.stats.emptyResponses += 1;
    playbackDiagnostics.noteSabrStatus(
      "empty-response",
      this.describeSabrStatus(uri, requestMetadata),
    );

    throw this.emptyResponseError(requestMetadata);
  }

  /**
   * Keep a segment the player did not ask for. Init segments are stored whole
   * (later init and index requests slice them); media segments are keyed by
   * their byte range so the matching request finds them without the network.
   */
  private cacheSegment(requestMetadata: SabrRequestMetadata, segment: SabrSegment): void {
    const { mediaHeader, data } = segment;
    const format = requestMetadata.format;
    if (!this.cacheManager || !mediaHeader || !data?.byteLength || !format) return;

    // Never store a partial segment: an init/index request hands back a slice
    // of the stream prefix, and caching that slice as the whole prefix would
    // serve truncated bytes to the next request.
    const declared = Number(mediaHeader.segmentLengthBytes ?? 0);
    if (Number.isFinite(declared) && declared > 0 && data.byteLength < declared) return;

    if (mediaHeader.isInitializationSegment) {
      this.cacheManager.setInitSegment(createSegmentCacheKey(mediaHeader, format), data);
    } else {
      this.cacheManager.setSegment(createSegmentCacheKey(mediaHeader, format), data);
    }
    this.stats.segmentsStored += 1;
  }

  /** Counters for the playback report. */
  public getStats(): ShakaPlayerAdapterStats {
    let cacheBytes = 0;
    const entries = this.cacheManager?.getCacheEntries();
    if (entries) {
      for (const cache of [entries.initSegmentCache, entries.segmentCache]) {
        for (const entry of cache.values()) cacheBytes += entry.size;
      }
    }
    return { ...this.stats, cacheBytes };
  }

  /** Compact SABR/UMP status for the playback report's event ring. */
  private describeSabrStatus(
    uri: string,
    requestMetadata: SabrRequestMetadata,
  ): Record<string, unknown> {
    const streamInfo = requestMetadata.streamInfo;
    return {
      url: uri,
      isInit: !!requestMetadata.isInit,
      range: requestMetadata.byteRange ?? null,
      streamProtectionStatus: streamInfo?.streamProtectionStatus?.status ?? null,
      sabrContextUpdate: !!streamInfo?.sabrContextUpdate,
      redirect: !!streamInfo?.redirect,
      backoffMs: streamInfo?.nextRequestPolicy?.backoffTimeMs ?? null,
      serverError: !!requestMetadata.error,
    };
  }

  /**
   * A response that carried no segment. Servers ask clients to come back later
   * with `nextRequestPolicy.backoffTimeMs` until the playback session is ready,
   * so treat that as a retryable backoff instead of a failed segment.
   */
  private emptyResponseError(requestMetadata: SabrRequestMetadata): Error {
    const backoffMs = requestMetadata.streamInfo?.nextRequestPolicy?.backoffTimeMs;
    if (backoffMs && backoffMs > 0) return new SabrBackoff(backoffMs);

    const range = requestMetadata.byteRange;
    const requested = range ? ` for byte range ${range.start}-${range.end}` : "";
    return new SabrEmptyResponse(`SABR server sent no segment${requested}`);
  }

  private async request(
    uri: string,
    request: shaka.extern.Request,
    requestType: shaka.net.NetworkingEngine.RequestType,
    init: RequestInit,
    abortController: AbortController,
    abortStatus: { canceled: boolean; timedOut: boolean },
    progressUpdated: shaka.extern.ProgressUpdated,
    headersReceived: shaka.extern.HeadersReceived,
    minBytes: number,
  ): Promise<shaka.extern.Response> {
    let requestMetadata: SabrRequestMetadata | undefined;
    try {
      requestMetadata = this.requestMetadataManager?.getRequestMetadata(uri);

      // Check the cache first.
      if (requestMetadata) {
        const cachedResponse = await this.handleCachedRequest(
          requestMetadata,
          uri,
          request,
          progressUpdated,
          headersReceived,
          requestType,
        );
        if (cachedResponse) {
          return cachedResponse;
        }
      }

      // We only make one InnerTube request through the player, and it needs to be proxied properly.
      const fetchFn =
        uri.includes("get_drm_license") && checkExtension() ? getInjectedProxyFunction() : fetch;

      // A SABR server that is not ready to serve media yet answers with policy
      // only and a backoff delay. Resend the same request after that delay
      // instead of failing the segment.
      for (let attempt = 0; ; attempt += 1) {
        try {
          playbackDiagnostics.noteSegmentRequest(uri, requestTypeName(requestType), attempt);
          const response = await fetchFn(uri, init);
          playbackDiagnostics.noteSegmentResponse(uri, response.status);
          headersReceived(headersToGenericObject(response.headers));

          if (requestMetadata && init.method !== "HEAD") {
            if (response.headers.get("content-type") === "application/vnd.yt-ump") {
              return await this.handleUmpResponse(
                response,
                requestMetadata,
                uri,
                request,
                requestType,
                progressUpdated,
                abortController,
                minBytes,
              );
            }

            // A segment request answered with anything but UMP carries no
            // usable media. Handing the bytes to Shaka would surface as a
            // parser error far away from the cause (an empty index response is
            // reported as MP4_SIDX_WRONG_BOX_TYPE), so fail this attempt with
            // the content type in the report and let the request retry.
            const contentType = response.headers.get("content-type") ?? "none";
            playbackDiagnostics.noteSabrStatus("unexpected-content-type", {
              ...this.describeSabrStatus(uri, requestMetadata),
              contentType,
              status: response.status,
            });
            throw createRecoverableError(
              `SABR segment answered with ${contentType} instead of UMP`,
              requestMetadata,
            );
          }

          // Handle other requests normally.
          const lastTime = Date.now();

          const arrayBuffer = await response.arrayBuffer();
          const currentTime = Date.now();

          progressUpdated(currentTime - lastTime, arrayBuffer.byteLength, 0);

          return this.createShakaResponse({
            uri,
            request,
            requestType,
            response,
            arrayBuffer,
          });
        } catch (error) {
          if (error instanceof SabrBackoff && attempt < MAX_BACKOFF_ATTEMPTS - 1) {
            this.stats.backoffRetries += 1;
            playbackDiagnostics.noteBackoff(error.delayMs, attempt + 1);
            console.log(
              "[ShakaPlayerAdapter] Server asked for a",
              error.delayMs,
              "ms backoff; retrying",
              uri.slice(0, 100),
            );
            await new Promise((resolve) => setTimeout(resolve, error.delayMs));
            continue;
          }
          if (error instanceof SabrBackoff) {
            playbackDiagnostics.noteBackoffFailure(
              `SABR server asked for a ${error.delayMs}ms backoff after ${MAX_BACKOFF_ATTEMPTS} attempts`,
              MAX_BACKOFF_ATTEMPTS,
            );
          }
          throw error;
        }
      }
    } catch (error) {
      playbackDiagnostics.noteRecoverable(error);
      if (abortStatus.canceled) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.OPERATION_ABORTED,
          uri,
          requestType,
        );
      } else if (abortStatus.timedOut) {
        throw new shaka.util.Error(
          shaka.util.Error.Severity.RECOVERABLE,
          shaka.util.Error.Category.NETWORK,
          shaka.util.Error.Code.TIMEOUT,
          uri,
          requestType,
        );
      } else if (error instanceof SabrEmptyResponse) {
        // Keep the reason visible in the playback report: a transport level
        // "HTTP error" hides that the SABR server simply sent no media.
        throw createRecoverableError(error.reason, requestMetadata);
      }
      throw new shaka.util.Error(
        shaka.util.Error.Severity.RECOVERABLE,
        shaka.util.Error.Category.NETWORK,
        shaka.util.Error.Code.HTTP_ERROR,
        uri,
        error,
        requestType,
      );
    }
  }

  public checkPlayerStatus(): asserts this is { player: shaka.Player } & this {
    if (!this.player) {
      throw new Error("Player not initialized");
    }
  }

  public getPlayerTime() {
    this.checkPlayerStatus();
    return this.player.getMediaElement()?.currentTime || 0;
  }

  public getPlaybackRate() {
    this.checkPlayerStatus();
    return this.player.getPlaybackRate();
  }

  public getBandwidthEstimate() {
    this.checkPlayerStatus();
    return this.player.getStats().estimatedBandwidth;
  }

  public getActiveTrackFormats(
    activeFormat: SabrFormat,
    sabrFormats: SabrFormat[],
  ): {
    videoFormat?: SabrFormat;
    audioFormat?: SabrFormat;
  } {
    this.checkPlayerStatus();

    const activeVariant = this.player
      .getVariantTracks()
      .find(
        (track) =>
          getUniqueFormatId(activeFormat) ===
          (activeFormat.width ? track.originalVideoId : track.originalAudioId),
      );

    if (!activeVariant) {
      return { videoFormat: undefined, audioFormat: undefined };
    }

    const formatMap = new Map(sabrFormats.map((format) => [getUniqueFormatId(format), format]));
    const videoFormat = activeVariant.originalVideoId
      ? formatMap.get(activeVariant.originalVideoId)
      : undefined;
    const audioFormat = activeVariant.originalAudioId
      ? formatMap.get(activeVariant.originalAudioId)
      : undefined;

    return {
      // The requested format is by definition the active track of its own type.
      // Resolving it through the manifest can pick a lookalike (same itag,
      // different xtags), which the SABR adapter then treats as a *different*
      // track and announces as fully buffered — so the server sends no media
      // for the track we actually asked for.
      videoFormat: activeFormat.width ? activeFormat : videoFormat,
      audioFormat: activeFormat.width ? audioFormat : activeFormat,
    };
  }

  public registerRequestInterceptor(interceptor: RequestFilter): void {
    this.checkPlayerStatus();

    const networkingEngine = this.player.getNetworkingEngine();
    if (!networkingEngine) return;

    this.requestFilter = async (type, request, context) => {
      if (
        type !== shaka.net.NetworkingEngine.RequestType.SEGMENT ||
        !isGoogleVideoURL(request.uris[0])
      )
        return;

      const modifiedRequest = await interceptor({
        headers: request.headers,
        url: request.uris[0],
        method: request.method,
        segment: {
          getStartTime: () => context?.segment?.getStartTime() ?? null,
          isInit: () => !context?.segment,
        },
        body: request.body,
      });

      if (modifiedRequest) {
        request.uris = modifiedRequest.url ? [modifiedRequest.url] : request.uris;
        request.method = modifiedRequest.method || request.method;
        request.headers = modifiedRequest.headers || request.headers;
        request.body = modifiedRequest.body || request.body;
      }
    };

    networkingEngine.registerRequestFilter(this.requestFilter);
  }

  public registerResponseInterceptor(interceptor: ResponseFilter): void {
    this.checkPlayerStatus();
    const networkingEngine = this.player.getNetworkingEngine();
    if (!networkingEngine) return;

    this.responseFilter = async (type, response, context) => {
      if (
        type !== shaka.net.NetworkingEngine.RequestType.SEGMENT ||
        !isGoogleVideoURL(response.uri)
      )
        return;

      const modifiedResponse = await interceptor({
        url: response.originalRequest.uris[0],
        method: response.originalRequest.method,
        headers: response.headers,
        data: response.data,
        makeRequest: async (url: string, headers: Record<string, string>) => {
          const retryParameters = this.player!.getConfiguration().streaming.retryParameters;
          const redirectRequest = shaka.net.NetworkingEngine.makeRequest([url], retryParameters);
          Object.assign(redirectRequest.headers, headers);

          const requestOperation = networkingEngine.request(type, redirectRequest, context);
          const redirectResponse = await requestOperation.promise;

          return {
            url: redirectResponse.uri,
            method: redirectResponse.originalRequest.method,
            headers: redirectResponse.headers,
            data: redirectResponse.data,
          };
        },
      });

      if (modifiedResponse) {
        response.data = modifiedResponse.data ?? response.data;
        Object.assign(response.headers, modifiedResponse.headers);
      }
    };

    networkingEngine.registerResponseFilter(this.responseFilter);
  }

  public createShakaResponse(args: ShakaResponseArgs): shaka.extern.Response {
    return makeResponse(
      headersToGenericObject(args.response.headers),
      (args.arrayBuffer as any) || new ArrayBuffer(0),
      args.response.status,
      args.uri,
      args.response.url,
      args.request,
      args.requestType,
    );
  }

  public dispose(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = undefined;
    }

    if (this.player) {
      const networkingEngine = this.player.getNetworkingEngine();

      if (networkingEngine && this.requestFilter && this.responseFilter) {
        networkingEngine.unregisterRequestFilter(this.requestFilter);
        networkingEngine.unregisterResponseFilter(this.responseFilter);
      }

      shaka.net.NetworkingEngine.unregisterScheme("http");
      shaka.net.NetworkingEngine.unregisterScheme("https");

      this.player = null;
    }
  }
}
