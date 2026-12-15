import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { useScrollLock } from "@vueuse/core";
import { useRouter } from "vue-router";
import { leavePage } from "@/lib/navigation";

/**
 * A temporary page closes back to the previous page when its surrounding page
 * background is clicked. The page's own content and other interactive controls
 * keep their normal behavior. The page behind stays still while it is open, so
 * only the temporary page scrolls.
 */
export function useLeaveOnOutsideClick(content: Ref<HTMLElement | null>): void {
  const router = useRouter();
  const scrollLocked = useScrollLock(document.documentElement);

  // The scrollbar disappears with the lock; its width is padded back so
  // nothing shifts, and fixed elements read it from `--scroll-lock-gap`.
  function lockScroll(): void {
    const root = document.documentElement;
    const gap = window.innerWidth - root.clientWidth;
    root.style.setProperty("--scroll-lock-gap", `${gap}px`);
    root.style.paddingRight = `${gap}px`;
    scrollLocked.value = true;
  }

  function unlockScroll(): void {
    const root = document.documentElement;
    scrollLocked.value = false;
    root.style.removeProperty("--scroll-lock-gap");
    root.style.paddingRight = "";
  }

  function onDocumentClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (content.value?.contains(target)) return;
    if (
      target instanceof Element &&
      target.closest("a, button, input, select, textarea, label, [role='option'], [role='listbox']")
    ) {
      return;
    }
    leavePage(router);
  }

  onMounted(() => {
    lockScroll();
    document.addEventListener("click", onDocumentClick);
  });
  onBeforeUnmount(() => {
    document.removeEventListener("click", onDocumentClick);
    unlockScroll();
  });
}
