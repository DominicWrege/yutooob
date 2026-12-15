const VOLUME_STORAGE_KEY = "yutooob.volume";
const THEATER_STORAGE_KEY = "yutooob.theater";

export function readStoredVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 1;
    const value = Number(raw);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  } catch {
    return 1;
  }
}

export function writeStoredVolume(volume: number): void {
  try {
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
  } catch {
    // Storage can be full or disabled; the current page still keeps the value.
  }
}

export function readStoredTheaterMode(): boolean {
  try {
    return window.localStorage.getItem(THEATER_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeStoredTheaterMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(THEATER_STORAGE_KEY, String(enabled));
  } catch {
    // Storage can be full or disabled; the current page still keeps the value.
  }
}
