import { ref, shallowRef, type Ref } from "vue";
import shaka from "shaka-player/dist/shaka-player.compiled";
import { SabrStreamingAdapter } from "googlevideo/sabr-streaming-adapter";
import { buildSabrFormat } from "googlevideo/utils";
import { ShakaPlayerAdapter } from "@/streaming/ShakaPlayerAdapter";
import { getInnertube } from "@/composables/useInnertube";
import { checkExtension } from "@/utils/helpers";
import { Constants } from "youtubei.js/web";

export type PlayerState = "idle" | "loading" | "playing" | "paused" | "error";

// Standalone proxy URL for rewriting googlevideo.com segment requests.
const PROXY_ORIGIN = import.meta.env.DEV
  ? "http://localhost:8080"
  : (import.meta.env.VITE_PROXY_BASE || "");

/** Encode a string to base64 safely (handles Unicode). */
function toBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** Extract a human-readable message from a Shaka error. */
function shakaErrorMessage(e: any): string {
  if (e instanceof (shaka as any).util.Error) {
    return `Shaka Error ${e.code} (${e.severity === 2 ? "CRITICAL" : "RECOVERABLE"}): ${e.message}`;
  }
  return e?.message || String(e);
}

export function useYoutubePlayer(containerRef: Ref<HTMLElement | null>) {
  const player = shallowRef<shaka.Player | null>(null);
  const error = ref<string | null>(null);
  const state = ref<PlayerState>("idle");

  let sabrAdapter: SabrStreamingAdapter | null = null;
  let playerAdapter: ShakaPlayerAdapter | null = null;
  let errorListenerAdded = false;
  let proxyFilterAdded = false;

  async function loadVideo(videoId: string) {
    state.value = "loading";
    error.value = null;

    try {
      shaka.polyfill.installAll();

      // 1. Get video info directly from YouTube.js (client-side)
      console.log("[Player] Initializing Innertube...");
      const innertube = await getInnertube();
      console.log("[Player] Innertube ready, fetching video info for", videoId);
      const info = await innertube.getInfo(videoId);
      console.log("[Player] Video info fetched, has SABR:", !!info.streaming_data?.server_abr_streaming_url);
      const sd = info.streaming_data;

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
        videoEl.style.width = "100%";
        videoEl.style.height = "100%";
        container.appendChild(videoEl);

        console.log("[Player] Video element created, creating Shaka player...");
        player.value = new shaka.Player();
        await player.value.attach(videoEl);
        console.log("[Player] Shaka attached to video element");
        player.value.configure({
          streaming: {
            rebufferingGoal: 15,
            bufferBehind: 30,
            failureCallback: (err: any) => {
              error.value = shakaErrorMessage(err);
              state.value = "error";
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
          parseInt(Constants.CLIENT_NAME_IDS[sessionCtx.clientName as keyof typeof Constants.CLIENT_NAME_IDS] as any) || 1,
        clientVersion: sessionCtx.clientVersion ?? "2.0",
      };

      // 4. Create/refresh SABR adapter
      if (sabrAdapter) sabrAdapter.dispose();

      playerAdapter = new ShakaPlayerAdapter();
      sabrAdapter = new SabrStreamingAdapter({
        playerAdapter: playerAdapter as any,
        clientInfo: clientInfo as any,
        enableCaching: true,
      } as any);

      // 5. Decipher the streaming URL (YouTube obfuscates it)
      const rawUrl = sd.server_abr_streaming_url;
      const decipher =
        typeof (innertube.session as any).player?.decipher === "function"
          ? (innertube.session as any).player.decipher
          : null;
      sabrAdapter.setStreamingURL(decipher ? await decipher(rawUrl) : rawUrl);

      // 6. Ustreamer config (needed for SABR request building)
      const ustreamerConfig =
        info.player_config?.media_common_config?.media_ustreamer_request_config
          ?.video_playback_ustreamer_config;
      if (ustreamerConfig) sabrAdapter.setUstreamerConfig(ustreamerConfig);

      // 7. Convert adaptive formats to SabrFormat[]
      const formats = sd.adaptive_formats.map((f) => buildSabrFormat(f as any));
      sabrAdapter.setServerAbrFormats(formats as any);

      // 8. Attach SABR adapter to Shaka (registers interceptors)
      await sabrAdapter.attach(player.value);

      // Wire googlevideo.com segment requests through the standalone proxy.
      if (!proxyFilterAdded && PROXY_ORIGIN) {
        const proxyUrl = new URL(PROXY_ORIGIN);
        const netEngine = player.value.getNetworkingEngine();
        if (netEngine) {
          netEngine.registerRequestFilter(async (_type, request) => {
            let url = new URL(request.uris[0]);

            if (
              (url.host.endsWith(".googlevideo.com") ||
                url.href.includes("drm")) &&
              !checkExtension()
            ) {
              const newUrl = new URL(url.toString());
              newUrl.searchParams.set("__host", url.host);
              newUrl.host = proxyUrl.host;
              newUrl.port = proxyUrl.port;
              newUrl.protocol = proxyUrl.protocol;
              url = newUrl;
            }

            request.uris[0] = url.toString();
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
      const manifestUri = "data:application/dash+xml;base64," + toBase64(dash);

      // Listen for Shaka errors that don't reject the load() promise
      if (!errorListenerAdded) {
        player.value.addEventListener("error", (event: any) => {
          const detail = event?.detail;
          if (detail) {
            console.error("[Player] Shaka error event:", detail);
            error.value = shakaErrorMessage(detail);
            state.value = "error";
          }
        });
        errorListenerAdded = true;
      }

      console.log("[Player] Loading DASH manifest...");
      await player.value.load(manifestUri);
      console.log("[Player] Manifest loaded, playback started");

      state.value = "playing";
    } catch (e: any) {
      error.value = shakaErrorMessage(e);
      state.value = "error";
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

  return { player, error, state, loadVideo, play, pause, seek, setVolume };
}
