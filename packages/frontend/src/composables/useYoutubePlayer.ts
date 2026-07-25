import { ref, shallowRef, type Ref } from "vue";
import shaka from "shaka-player/dist/shaka-player.compiled";
import { SabrStreamingAdapter } from "googlevideo/sabr-streaming-adapter";
import { buildSabrFormat } from "googlevideo/utils";
import { ShakaPlayerAdapter } from "@/streaming/ShakaPlayerAdapter";
import { getInnertube } from "@/composables/useInnertube";
import { Constants } from "youtubei.js/web";

export type PlayerState = "idle" | "loading" | "playing" | "paused" | "error";

export function useYoutubePlayer(containerRef: Ref<HTMLElement | null>) {
  const player = shallowRef<shaka.Player | null>(null);
  const error = ref<string | null>(null);
  const state = ref<PlayerState>("idle");

  let sabrAdapter: SabrStreamingAdapter | null = null;
  let playerAdapter: ShakaPlayerAdapter | null = null;

  async function loadVideo(videoId: string) {
    state.value = "loading";
    error.value = null;

    try {
      shaka.polyfill.installAll();

      // 1. Get video info directly from YouTube.js (client-side)
      const innertube = await getInnertube();
      const info = await innertube.getInfo(videoId);
      const sd = info.streaming_data;

      if (!sd?.server_abr_streaming_url) {
        throw new Error("No SABR streaming data available for this video");
      }

      // 2. Create Shaka player (once, reused across videos)
      if (!player.value) {
        player.value = new shaka.Player();
        const el = containerRef.value;
        if (!el) throw new Error("Player container not found");
        await (player.value.attach as any)(el);
        player.value.configure({
          streaming: { rebufferingGoal: 15, bufferBehind: 30 },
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

      // 9. Generate a real DASH manifest via YouTube.js's toDash()
      const dash = await (info as any).toDash({
        manifest_options: {
          is_sabr: true,
          captions_format: "vtt",
          include_thumbnails: false,
        },
      });
      const manifestUri = "data:application/dash+xml;base64," + btoa(dash);
      await player.value.load(manifestUri);

      state.value = "playing";
    } catch (e: any) {
      error.value = e.message || "Playback failed";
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
