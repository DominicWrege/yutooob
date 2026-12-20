/// <reference types="vite/client" />

/**
 * Build identity, replaced by Vite's `define` (see vite.config.ts). Declared as
 * plain globals so the rest of the app can read them without importing an env
 * module. `vite.config.ts` always defines both, falling back to "unknown".
 */
declare const __APP_COMMIT__: string;
declare const __APP_VERSION__: string;

interface YutooobPlaybackDebugHook {
  /** Push a synthetic fatal Shaka error through the player's error path. */
  fail: () => void;
  /** Where the hook is hooked up, for tests that must wait for the player. */
  context: () => { videoId: string | null; hasPlayer: boolean };
  /** The last published report text, or null before the first error. */
  report: () => string | null;
  /** Track/menu state: renditions, subtitle tracks and the playback rate. */
  tracks: () => {
    qualityLevels: { height: number; bandwidth: number }[];
    autoQuality: boolean;
    subtitleTracks: { language: string; label: string }[];
    activeSubtitleId: number | null;
    audioTracks: { language: string; label: string }[];
    activeAudioId: number | null;
    playbackRate: number;
    /** ABR height ceiling from the default-quality preference, null for auto. */
    qualityCap: number | null;
  };
  /** SABR transport counters: cache hits, extra segments kept, empty responses. */
  stats: () => {
    segmentsFromCache: number;
    segmentsStored: number;
    emptyResponses: number;
    backoffRetries: number;
    backoffWaits: number;
    backoffsSkipped: number;
    attestationRetries: number;
    cacheBytes: number;
  } | null;
}

interface Window {
  /** Last playback error report as copyable text (`copy(window.__yutooobPlaybackError)`). */
  __yutooobPlaybackError?: string;
  /** The same report as structured data. */
  __yutooobPlaybackReport?: object;
  /** Development-only test hook; absent in production builds. */
  __yutooobPlaybackDebug?: YutooobPlaybackDebugHook;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}
