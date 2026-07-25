import { ref, shallowRef, type Ref } from "vue";
import shaka from "shaka-player/dist/shaka-player.compiled";
import { SabrStreamingAdapter } from "googlevideo/sabr-streaming-adapter";
import { ShakaPlayerAdapter } from "@/streaming/ShakaPlayerAdapter";
import { createPlaceholderManifest } from "@/streaming/manifest";
import { api } from "@/lib/api";

interface SabrStreamingConfig {
  serverAbrUrl: string;
  ustreamerConfig: string | null;
  formats: Array<{
    itag: number;
    mimeType: string;
    bitrate: number;
    width: number | null;
    height: number | null;
    contentLength: number | null;
    fps: number | null;
    audioChannels: number | null;
    audioSampleRate: number | null;
    qualityLabel: string | null;
  }>;
  clientInfo: { clientName: string; clientVersion: string };
}

export type PlayerState = "idle" | "loading" | "playing" | "paused" | "error";

export function useYoutubePlayer(containerRef: Ref<HTMLElement | null>) {
  const player = shallowRef<shaka.Player | null>(null);
  const error = ref<string | null>(null);
  const state = ref<PlayerState>("idle");

  async function loadVideo(videoId: string) {
    state.value = "loading";
    error.value = null;

    try {
      shaka.polyfill.installAll();

      if (!player.value) {
        player.value = new shaka.Player();
        const el = containerRef.value;
        if (!el) throw new Error("Player container not found");
        // shaka v5 attach expects HTMLElement | HTMLMediaElement
        await (player.value.attach as any)(el);
        player.value.configure({ streaming: { rebufferingGoal: 15, bufferBehind: 30 } });
      }

      const config: SabrStreamingConfig = await api.get(`/youtube/streaming/${videoId}`);

      const playerAdapter = new ShakaPlayerAdapter();
      const sabrAdapter = new SabrStreamingAdapter({
        playerAdapter: playerAdapter as any,
        clientInfo: config.clientInfo as any,
        enableCaching: true,
      } as any);

      sabrAdapter.setStreamingURL(config.serverAbrUrl);
      if (config.ustreamerConfig) sabrAdapter.setUstreamerConfig(config.ustreamerConfig);
      sabrAdapter.setServerAbrFormats(config.formats as any);

      await sabrAdapter.attach(player.value);

      const manifest =
        "data:application/dash+xml;base64," + btoa(createPlaceholderManifest(config.formats));
      await player.value.load(manifest);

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
