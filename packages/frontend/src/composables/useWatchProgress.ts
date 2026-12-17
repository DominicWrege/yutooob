import { ref } from "vue";
import { api, ApiError } from "@/lib/api";
import type { WatchProgress } from "@/types";
import { apiBase } from "@/lib/basePath";

/** A saved position closer than this to the start is not worth resuming. */
export const RESUME_MIN_SECONDS = 5;
/** A saved position this close to the end means the video was finished. */
export const RESUME_END_MARGIN_SECONDS = 10;

/**
 * The viewer's saved position for a video, kept with the account so it follows
 * a signed-in viewer between devices and reloads.
 *
 * Reads and writes are best effort: a signed-out viewer gets a 401 (after which
 * the client stops asking), and a network hiccup must never disturb playback.
 */
export function useWatchProgress() {
  /** The account has no session; stop spending requests on it. */
  const unavailable = ref(false);

  async function load(videoId: string): Promise<WatchProgress | null> {
    if (unavailable.value) return null;
    try {
      const data = await api.get<{ progress: WatchProgress | null }>(
        `/progress/${encodeURIComponent(videoId)}`,
      );
      const saved = data.progress;
      if (!saved) return null;
      if (saved.positionSeconds < RESUME_MIN_SECONDS) return null;
      if (
        saved.durationSeconds > 0 &&
        saved.durationSeconds - saved.positionSeconds <= RESUME_END_MARGIN_SECONDS
      ) {
        return null;
      }
      return saved;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) unavailable.value = true;
      return null;
    }
  }

  async function save(videoId: string, position: number, duration: number): Promise<void> {
    if (unavailable.value) return;
    try {
      await api.put(`/progress/${encodeURIComponent(videoId)}`, { position, duration });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) unavailable.value = true;
      // Otherwise: best effort. The next save a few seconds later will do.
    }
  }

  /**
   * The same write for a page that is going away, where the normal request
   * would be cancelled; `keepalive` lets the browser finish it after teardown.
   */
  function saveOnLeave(videoId: string, position: number, duration: number): void {
    if (unavailable.value || !Number.isFinite(position) || position < 1) return;
    void fetch(`${apiBase}/progress/${encodeURIComponent(videoId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ position, duration: Number.isFinite(duration) ? duration : 0 }),
      keepalive: true,
    }).catch(() => {});
  }

  return { load, save, saveOnLeave, unavailable };
}
