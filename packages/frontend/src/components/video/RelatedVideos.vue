<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { ChevronLeft, ChevronRight } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import type { NormalizedVideo } from "@/types";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoCard from "@/components/video/VideoCard.vue";

const props = defineProps<{ videoId: string }>();

const { getRelated } = useYouTube();
const { items, loading, loadingMore, error, continuation, load, loadMore } =
  usePagedList<NormalizedVideo>((cursor) => getRelated(props.videoId, cursor));

const scroller = ref<HTMLElement | null>(null);
const isAtStart = ref(true);
const isAtEnd = ref(false);
const hasOverflow = ref(false);

/** Keeps the arrow buttons in step with the scroll position. */
function syncScrollState(): void {
  const el = scroller.value;
  if (!el) return;

  hasOverflow.value = el.scrollWidth > el.clientWidth + 1;
  isAtStart.value = el.scrollLeft <= 8;
  isAtEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
}

/**
 * Reaching the end of the shelf pulls the next page. The overflow check keeps
 * the initial skeleton row (which is narrower than the shelf) from fetching a
 * page the user has not asked for.
 */
function maybeLoadMore(): void {
  const el = scroller.value;
  if (!el || loading.value || loadingMore.value || !continuation.value) return;
  if (el.scrollWidth <= el.clientWidth) return;
  if (el.scrollLeft + el.clientWidth < el.scrollWidth - 400) return;
  void loadMore();
}

function handleScroll(): void {
  syncScrollState();
  maybeLoadMore();
}

function scrollByPage(direction: -1 | 1): void {
  const el = scroller.value;
  if (!el) return;
  el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: "smooth" });
}

let observer: ResizeObserver | null = null;

watch(
  () => props.videoId,
  async () => {
    await load();
    await nextTick();
    // A new video starts the shelf at its beginning, not where the old one was.
    if (scroller.value) scroller.value.scrollLeft = 0;
    syncScrollState();
  },
  { immediate: true },
);

// The shelf is a fixed-width row, so a viewport resize can change whether it
// overflows — but it does not change the page contents.
const resizeObserverSupported = typeof ResizeObserver !== "undefined";
if (resizeObserverSupported) observer = new ResizeObserver(() => syncScrollState());

watch(scroller, (el) => {
  observer?.disconnect();
  if (el) observer?.observe(el);
});

onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <section v-if="loading || items.length || error" class="mt-8" data-testid="related-videos">
    <h2 class="mb-4 text-lg font-semibold">Related videos</h2>

    <div class="relative">
      <div
        v-if="hasOverflow && !isAtStart"
        class="pointer-events-none absolute inset-y-0 left-0 z-10 hidden w-14 items-center justify-start bg-gradient-to-r from-background to-transparent md:flex"
      >
        <Button
          variant="secondary"
          size="icon-sm"
          class="pointer-events-auto rounded-full shadow-md"
          aria-label="Scroll recommendations back"
          @click="scrollByPage(-1)"
        >
          <ChevronLeft />
        </Button>
      </div>
      <div
        v-if="hasOverflow && !isAtEnd"
        class="pointer-events-none absolute inset-y-0 right-0 z-10 hidden w-14 items-center justify-end bg-gradient-to-l from-background to-transparent md:flex"
      >
        <Button
          variant="secondary"
          size="icon-sm"
          class="pointer-events-auto rounded-full shadow-md"
          aria-label="Scroll recommendations forward"
          @click="scrollByPage(1)"
        >
          <ChevronRight />
        </Button>
      </div>

      <div
        ref="scroller"
        class="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]"
        data-testid="related-scroller"
        @scroll.passive="handleScroll"
      >
        <template v-if="loading">
          <div v-for="n in 6" :key="n" class="w-64 shrink-0 space-y-2">
            <Skeleton class="aspect-video rounded-lg" />
            <Skeleton class="h-4 w-3/4" />
            <Skeleton class="h-3 w-1/2" />
          </div>
        </template>

        <div v-for="video in items" :key="video.id" class="w-64 shrink-0 snap-start">
          <VideoCard :video="video" />
        </div>

        <div v-if="loadingMore" class="flex w-16 shrink-0 items-center justify-center">
          <div
            class="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
          />
        </div>
      </div>
    </div>

    <p v-if="error" class="mt-2 text-sm text-destructive">{{ error }}</p>
    <p v-else-if="!loading && !items.length" class="text-sm text-muted-foreground">
      No recommendations to show.
    </p>
  </section>
</template>
