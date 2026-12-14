import { onBeforeUnmount, onMounted } from "vue";

/**
 * Keyboard shortcuts for the watch page.
 *
 * Space toggles playback, `]` and `[` move to the next/previous playlist video,
 * and the left/right arrows seek five seconds within the current video.
 * They listen on `window` so they work whatever has focus — except a text field:
 * typing in the search box must never pause the video or skip a playlist entry.
 */
export interface PlayerShortcutHandlers {
  togglePlay: () => void;
  seekBy: (delta: number) => void;
  next: () => void;
  previous: () => void;
}

/** How far one arrow-key press moves inside the video. */
const SEEK_STEP_SECONDS = 5;

/** A focused element that expects typed characters, not playback keys. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;

  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function usePlayerShortcuts(handlers: PlayerShortcutHandlers): void {
  function onKeydown(event: KeyboardEvent): void {
    // Leave browser and OS combinations alone, and do not repeat an action
    // while a key is held down.
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.repeat) return;
    if (isTypingTarget(event.target)) return;

    switch (event.key) {
      case " ":
      case "Spacebar":
        // Also stops the page scrolling and a focused button being clicked:
        // the shortcut is the only thing space should do on this page.
        event.preventDefault();
        handlers.togglePlay();
        break;
      case "]":
        event.preventDefault();
        handlers.next();
        break;
      case "[":
        event.preventDefault();
        handlers.previous();
        break;
      case "ArrowRight":
        event.preventDefault();
        handlers.seekBy(SEEK_STEP_SECONDS);
        break;
      case "ArrowLeft":
        event.preventDefault();
        handlers.seekBy(-SEEK_STEP_SECONDS);
        break;
      default:
        break;
    }
  }

  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
