import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter, type Ref } from "vue";

/**
 * Calls `onReach` when the sentinel element approaches the viewport. `busy`
 * guards against overlapping loads; pages keep the sentinel mounted only while
 * another page exists, so it re-triggers after each load.
 */
export function useInfiniteScroll(
  sentinel: Ref<HTMLElement | null>,
  onReach: () => void,
  busy: MaybeRefOrGetter<boolean>,
): void {
  let observer: IntersectionObserver | null = null;

  function observe(element: HTMLElement | null): void {
    observer?.disconnect();
    observer = null;
    if (!element) return;

    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !toValue(busy)) onReach();
      },
      // Start loading before the sentinel is actually visible.
      { rootMargin: "600px 0px" },
    );
    observer.observe(element);
  }

  watch(sentinel, observe, { flush: "post", immediate: true });
  onBeforeUnmount(() => observer?.disconnect());
}
