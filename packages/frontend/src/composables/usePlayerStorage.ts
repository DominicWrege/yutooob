import { useLocalStorage } from "@vueuse/core";

const VOLUME_STORAGE_KEY = "yutooob.volume";
const THEATER_STORAGE_KEY = "yutooob.theater";

/** Persisted playback volume (0–1), kept in sync across tabs. */
export function useStoredVolume() {
  return useLocalStorage<number>(VOLUME_STORAGE_KEY, 1, {
    serializer: {
      read: (raw) => {
        const value = Number.parseFloat(raw);
        return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
      },
      write: (value) => String(value),
    },
  });
}

/** Persisted theater-mode flag. */
export function useStoredTheaterMode() {
  return useLocalStorage(THEATER_STORAGE_KEY, false, { flush: "sync" });
}
