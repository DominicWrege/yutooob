import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { useRouter } from "vue-router";
import { leavePage } from "@/lib/navigation";

/**
 * A temporary page closes back to the previous page when its surrounding page
 * background is clicked. The page's own content and other interactive controls
 * keep their normal behavior.
 */
export function useLeaveOnOutsideClick(content: Ref<HTMLElement | null>): void {
  const router = useRouter();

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

  onMounted(() => document.addEventListener("click", onDocumentClick));
  onBeforeUnmount(() => document.removeEventListener("click", onDocumentClick));
}
