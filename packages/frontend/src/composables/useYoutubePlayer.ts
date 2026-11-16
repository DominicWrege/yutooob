import { onBeforeUnmount, ref, shallowRef, type Ref } from "vue";
import shaka from "shaka-player/dist/shaka-player.compiled";
import { buildSabrFormat } from "googlevideo/utils";
import { SabrStreamingAdapter } from "googlevideo/sabr-streaming-adapter";
import { ShakaPlayerAdapter } from "@/streaming/ShakaPlayerAdapter";
import { getInnertube } from "@/composables/useInnertube";
import { getContentPoToken, rejectContentPoToken } from "@/streaming/poToken";
import { playbackDiagnostics } from "@/diagnostics/playbackDiagnostics";
import type {
  PlaybackBufferedRange,
  PlaybackFormat,
  PlaybackSabrState,
  PlaybackSnapshot,
} from "@/diagnostics/playbackReport";
import { proxySegmentUrl } from "@/streaming/proxyUrl";
import { Constants } from "youtubei.js/web";

export type PlayerState = "idle" | "loading" | "playing" | "paused" | "error";

/** Extract a human-readable message from a Shaka error. */
function shakaErrorMessage(e: any): string {
  if (e instanceof (shaka as any).util.Error) {
    const severity = e.severity === 2 ? "CRITICAL" : "RECOVERABLE";
    const message = typeof e.message === "string" ? e.message : "";
    // Shaka's own message already names the code ("Shaka Error 3004"); do not
    // repeat it, which read as "Shaka Error 3004 (CRITICAL): Shaka Error 3004".
    return message.toLowerCase().startsWith("shaka error")
      ? `${message} (${severity})`
      : `Shaka Error ${e.code} (${severity}): ${message}`;
  }
  return e?.message || String(e);
}

function summarizeVideoTrack(track: shaka.extern.Track): PlaybackFormat {
  return {
    itag: track.originalVideoId ?? track.videoId ?? undefined,
    codec: track.videoCodec ?? track.codecs ?? undefined,
    mimeType: track.videoMimeType ?? undefined,
    width: track.width ?? undefined,
    height: track.height ?? undefined,
    frameRate: track.frameRate ?? undefined,
    bandwidth: track.videoBandwidth ?? track.bandwidth,
  };
}

function summarizeAudioTrack(track: shaka.extern.Track): PlaybackFormat {
  return {
    itag: track.originalAudioId ?? track.audioId ?? undefined,
    codec: track.audioCodec ?? undefined,
    mimeType: track.audioMimeType ?? undefined,
    channels: track.channelsCount ?? undefined,
    bandwidth: track.audioBandwidth ?? track.bandwidth,
  };
}

export function useYoutubePlayer(containerRef: Ref<HTMLElement | null>) {
  const player = shallowRef<shaka.Player | null>(null);
  /**
   * The media element Shaka drives. Exposed so callers can add playback
   * listeners (SponsorBlock skips, progress reporting) without reaching
   * through the player object.
   */
  const mediaElement = shallowRef<HTMLVideoElement | null>(null);
  const error = ref<string | null>(null);
  const state = ref<PlayerState>("idle");
  /**
   * The copy-pasteable playback report for the current error. Set on every error
   * the player reports; shown by the watch page's overlay.
   */
  const errorReport = ref<string | null>(null);

  let sabrAdapter: SabrStreamingAdapter | null = null;
  let playerAdapter: ShakaPlayerAdapter | null = null;
  let errorListenerAdded = false;
  let proxyFilterAdded = false;
  let manifestUrl: string | null = null;

  let currentVideoId: string | null = null;
  let sabrSetup: PlaybackSabrState = {
    streamingUrl: "unknown",
    poToken: "unknown",
    ustreamerConfig: "unknown",
    adapterAttached: false,
  };

  /** Everything the report says about the current playback, best effort. */
  function capturePlaybackSnapshot(): PlaybackSnapshot {
    const adapterStats = playerAdapter?.getStats();
    const snapshot: PlaybackSnapshot = {
      state: state.value,
      videoId: currentVideoId ?? undefined,
      sabr: {
        ...sabrSetup,
        ...(adapterStats
          ? {
              cachedSegments: adapterStats.segmentsFromCache,
              storedSegments: adapterStats.segmentsStored,
              emptyResponses: adapterStats.emptyResponses,
              backoffRetries: adapterStats.backoffRetries,
              cachedBytes: adapterStats.cacheBytes,
            }
          : {}),
      },
      backoff: playbackDiagnostics.backoff,
    };

    try {
      const element = player.value?.getMediaElement() as HTMLVideoElement | null | undefined;
      if (element) {
        snapshot.duration = element.duration;
        snapshot.currentTime = element.currentTime;
        snapshot.paused = element.paused;
        snapshot.readyState = element.readyState;
        snapshot.networkState = element.networkState;
        const ranges: PlaybackBufferedRange[] = [];
        for (let index = 0; index < element.buffered.length && index < 6; index += 1) {
          ranges.push({
            start: element.buffered.start(index),
            end: element.buffered.end(index),
          });
        }
        snapshot.buffered = ranges;
      }
    } catch {
      // The media element or its buffered ranges may be unavailable mid-teardown.
    }

    try {
      const shakaPlayer = player.value;
      if (shakaPlayer) {
        const tracks = shakaPlayer.getVariantTracks();
        snapshot.variantCount = tracks.length;
        const active = tracks.find((track) => track.active) ?? tracks[0];
        if (active) {
          snapshot.video = summarizeVideoTrack(active);
          snapshot.audio = summarizeAudioTrack(active);
        }
        snapshot.bandwidthEstimate = shakaPlayer.getStats().estimatedBandwidth;
      }
    } catch {
      // No manifest loaded yet: the report simply has no track information.
    }

    return snapshot;
  }

  /**
   * Single error path: log the report, expose it on the window and show the
   * overlay. Both Shaka surfaces and the load promise funnel through here.
   */
  function handlePlaybackError(thrown: unknown, source: string): void {
    // Set the error state first so the report's snapshot describes the state
    // the user saw (state: error), not the one before the failure.
    error.value = shakaErrorMessage(thrown);
    state.value = "error";
    playbackDiagnostics.pushEvent("error", source);
    const capture = playbackDiagnostics.capture(thrown, capturePlaybackSnapshot(), source);
    errorReport.value = capture.text;
  }

  async function loadVideo(videoId: string) {
    state.value = "loading";
    error.value = null;
    errorReport.value = null;
    currentVideoId = videoId;
    sabrSetup = {
      streamingUrl: "unknown",
      poToken: "unknown",
      ustreamerConfig: "unknown",
      adapterAttached: false,
    };
    playbackDiagnostics.startVideo(videoId);

    try {
      shaka.polyfill.installAll();

      // 1. Get video info directly from YouTube.js (client-side)
      console.log("[Player] Initializing Innertube...");
      const innertube = await getInnertube();

      // SABR refuses to stream protected videos without a PO token. It has to
      // be present on the player request too: that is what marks the resulting
      // stream as attested, not just the ABR body.
      console.log("[Player] Fetching PO token for", videoId);
      const poToken = await getContentPoToken(videoId).catch((tokenError) => {
        console.warn("[Player] PO token unavailable:", tokenError);
        playbackDiagnostics.pushEvent("po-token", "unavailable", {
          error: tokenError?.message,
        });
        return null;
      });
      sabrSetup.poToken = poToken ? "present" : "missing";
      playbackDiagnostics.pushEvent("po-token", poToken ? "acquired" : "missing");

      console.log("[Player] Innertube ready, fetching video info for", videoId);
      const info = await innertube.getInfo(videoId, poToken ? { po_token: poToken } : undefined);
      console.log(
        "[Player] Video info fetched, has SABR:",
        !!info.streaming_data?.server_abr_streaming_url,
      );
      const sd = info.streaming_data;
      playbackDiagnostics.pushEvent("info", "video info fetched", {
        hasSabrStreamingUrl: !!sd?.server_abr_streaming_url,
        formats: sd?.adaptive_formats?.length ?? 0,
      });

      if (!sd?.server_abr_streaming_url) {
        throw new Error("No SABR streaming data available for this video");
      }

      // 2. Create Shaka player (once, reused across videos)
      if (!player.value) {
        const container = containerRef.value;
        if (!container) throw new Error("Player container not found");

        // Shaka v4 attach() requires an HTMLMediaElement, not a bare div.
        const videoEl = document.createElement("video");
        videoEl.autoplay = true;
        // Browsers block unmuted autoplay without a user gesture, so give the
        // user controls rather than silently sitting on a paused frame.
        videoEl.controls = true;
        videoEl.playsInline = true;
        videoEl.style.width = "100%";
        videoEl.style.height = "100%";
        container.appendChild(videoEl);
        mediaElement.value = videoEl;

        console.log("[Player] Video element created, creating Shaka player...");
        player.value = new shaka.Player();
        await player.value.attach(videoEl);
        console.log("[Player] Shaka attached to video element");
        player.value.configure({
          streaming: {
            rebufferingGoal: 15,
            bufferBehind: 30,
            failureCallback: (err: any) => {
              handlePlaybackError(err, "streaming.failureCallback");
            },
          },
        });
      }

      // 3. Build SABR client info from the Innertube session
      const sessionCtx = (innertube.session as any).context?.client ?? {};
      const clientInfo = {
        osName: sessionCtx.osName ?? "Windows",
        osVersion: sessionCtx.osVersion ?? "10.0",
        clientName:
          parseInt(
            Constants.CLIENT_NAME_IDS[
              sessionCtx.clientName as keyof typeof Constants.CLIENT_NAME_IDS
            ] as any,
          ) || 1,
        clientVersion: sessionCtx.clientVersion ?? "2.0",
      };

      // 4. Create/refresh SABR adapter
      if (sabrAdapter) sabrAdapter.dispose();

      playerAdapter = new ShakaPlayerAdapter();
      // A SABR response can carry several segments, so the cache has to hold
      // more than the default 3 MB; the extras are served to the following
      // segment requests instead of asking the server for data it considers
      // already delivered.
      sabrAdapter = new SabrStreamingAdapter({
        playerAdapter: playerAdapter as any,
        clientInfo: clientInfo as any,
        enableCaching: true,
        maxCacheSizeMB: 128,
        // Keep entries for the whole session: the SABR server stops resending
        // segments it already delivered, so an expired entry would turn into a
        // policy-only answer and a dead player. The size cap does the real
        // bounding; oldest (already played) segments are evicted first.
        maxCacheAgeSeconds: 1800,
      } as any);

      // A rejected attestation needs a freshly minted token on the next request.
      playerAdapter.onPoTokenRejected = () => {
        rejectContentPoToken(videoId);
        playbackDiagnostics.pushEvent("po-token", "rejected by server");
      };

      // Every ABR request carries a content-bound token; asking for it each
      // time lets a long playback pick up a renewed one. Without a token,
      // unprotected videos still play, so a missing token is only a warning.
      if (poToken) {
        sabrAdapter.onMintPoToken(() => getContentPoToken(videoId));
      } else {
        console.warn("[Player] No PO token; protected videos will not play");
      }

      // 5. Decipher the streaming URL (YouTube obfuscates the `n` param).
      // decipher() is a Player method that reads `this.data`: it must be
      // invoked on the player instance, never detached.
      const rawUrl = sd.server_abr_streaming_url;
      const playerClient = (innertube.session as any).player;
      const streamingUrl =
        typeof playerClient?.decipher === "function" ? await playerClient.decipher(rawUrl) : rawUrl;
      sabrAdapter.setStreamingURL(streamingUrl);
      sabrSetup.streamingUrl = "set";
      playbackDiagnostics.pushEvent("sabr", "streaming URL set");

      // 6. Ustreamer config (needed for SABR request building)
      const ustreamerConfig =
        info.player_config?.media_common_config?.media_ustreamer_request_config
          ?.video_playback_ustreamer_config;
      if (ustreamerConfig) sabrAdapter.setUstreamerConfig(ustreamerConfig);
      sabrSetup.ustreamerConfig = ustreamerConfig ? "present" : "missing";
      playbackDiagnostics.pushEvent(
        "sabr",
        ustreamerConfig ? "ustreamer config set" : "ustreamer config missing",
      );

      // 7. Convert adaptive formats to SabrFormat[]
      const formats = sd.adaptive_formats.map((f) => buildSabrFormat(f as any));
      sabrAdapter.setServerAbrFormats(formats as any);
      playbackDiagnostics.pushEvent("sabr", "server ABR formats configured", {
        formats: formats.length,
      });

      // 8. Attach SABR adapter to Shaka (registers interceptors)
      await sabrAdapter.attach(player.value);
      sabrSetup.adapterAttached = true;
      playbackDiagnostics.pushEvent("sabr", "adapter attached");

      // Route googlevideo.com segment requests through the same-origin proxy.
      if (!proxyFilterAdded) {
        const netEngine = player.value.getNetworkingEngine();
        if (netEngine) {
          netEngine.registerRequestFilter(async (_type, request) => {
            request.uris[0] = proxySegmentUrl(request.uris[0]);
          });
        }
        proxyFilterAdded = true;
      }

      // 9. Generate a real DASH manifest via YouTube.js's toDash()
      const dash = await (info as any).toDash({
        manifest_options: {
          is_sabr: true,
          captions_format: "vtt",
          include_thumbnails: false,
        },
      });
      // Shaka has no `data:` scheme handler, so serve the manifest from a blob.
      if (manifestUrl) URL.revokeObjectURL(manifestUrl);
      manifestUrl = URL.createObjectURL(new Blob([dash], { type: "application/dash+xml" }));

      // Listen for Shaka errors that don't reject the load() promise, and keep a
      // compact record of format switches for the report.
      if (!errorListenerAdded) {
        player.value.addEventListener("error", (event: any) => {
          const detail = event?.detail;
          if (detail) handlePlaybackError(detail, "player.error");
        });
        player.value.addEventListener("adaptation", () => {
          const snapshot = capturePlaybackSnapshot();
          playbackDiagnostics.noteAdaptation({
            video: snapshot.video ?? null,
            audio: snapshot.audio ?? null,
            bandwidthEstimate: snapshot.bandwidthEstimate ?? null,
          });
        });
        errorListenerAdded = true;
      }

      console.log("[Player] Loading DASH manifest...");
      playbackDiagnostics.pushEvent("manifest", "loading DASH manifest");
      await player.value.load(manifestUrl);
      console.log("[Player] Manifest loaded, playback started");

      state.value = "playing";
      playbackDiagnostics.pushEvent("state", "playing");
    } catch (e: any) {
      handlePlaybackError(e, "loadVideo");
    }
  }

  function play() {
    (player.value?.getMediaElement() as HTMLVideoElement | undefined)?.play();
    state.value = "playing";
  }
  function pause() {
    (player.value?.getMediaElement() as HTMLVideoElement | undefined)?.pause();
    state.value = "paused";
  }
  function seek(time: number) {
    const el = player.value?.getMediaElement() as HTMLVideoElement | undefined;
    if (el) el.currentTime = time;
  }
  function setVolume(vol: number) {
    const el = player.value?.getMediaElement() as HTMLVideoElement | undefined;
    if (el) el.volume = vol;
  }

  // Test hook: lets the Playwright suite force a fatal error deterministically
  // instead of depending on YouTube flakiness. Development builds only.
  if (import.meta.env.DEV) {
    const hook: YutooobPlaybackDebugHook = {
      fail: () => {
        const synthetic = new shaka.util.Error(
          shaka.util.Error.Severity.CRITICAL,
          shaka.util.Error.Category.MEDIA,
          shaka.util.Error.Code.MP4_SIDX_WRONG_BOX_TYPE,
          "synthetic playback failure from the debug hook",
          "https://rr1---sn-debug.googlevideo.com/videoplayback?expire=1&sig=SECRET_SIGNATURE&n=SECRET_N",
          { synthetic: true },
        );
        handlePlaybackError(synthetic, "debug-hook");
      },
      context: () => ({ videoId: currentVideoId, hasPlayer: player.value !== null }),
      report: () => playbackDiagnostics.lastReportText,
      stats: () => playerAdapter?.getStats() ?? null,
    };
    window.__yutooobPlaybackDebug = hook;
    onBeforeUnmount(() => {
      if (window.__yutooobPlaybackDebug === hook) delete window.__yutooobPlaybackDebug;
    });
  }

  onBeforeUnmount(() => {
    mediaElement.value = null;
  });

  return {
    player,
    mediaElement,
    error,
    errorReport,
    state,
    loadVideo,
    play,
    pause,
    seek,
    setVolume,
  };
}
