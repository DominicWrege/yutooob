<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { ListVideo, Play, X } from "@lucide/vue";
import type { NormalizedPlaylistDetails, NormalizedVideo } from "@/types";
import { formatDuration, formatViewCount } from "@/lib/utils";
import { onThumbnailError, videoThumbnail, videoThumbnailFallback } from "@/lib/thumbnail";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

/**
 * The playlist a video was opened from, with the current item marked.
 *
 * `vertical` is the side column (beside the player in the standard layout, under
 * it on narrow screens); `horizontal` is the strip below the player in theater
 * mode, where a column has nowhere to go. Both keep their own scroll so a long
 * playlist never pushes the page around.
 */
const props = withDefaults(
  defineProps<{
    playlist: NormalizedPlaylistDetails | null;
    videos: NormalizedVideo[];
    activeVideoId: string | null;
    /** Playlist id to keep in the watch URL; falls back to the header's id. */
    listId?: string | null;
    continuation?: string | null;
    loadingMore?: boolean;
    orientation?: "vertical" | "horizontal";
  }>(),
  { orientation: "vertical" },
);

const emit = defineEmits<{
  close: [];
  loadMore: [];
}>();

const effectiveListId = computed(() => props.listId ?? props.playlist?.id ?? null);

/**
 * Playlist rows are real links, so a middle click (or ctrl/cmd click) opens the
 * video in a new tab with the same queue instead of only working as a button.
 */
function watchLocation(video: NormalizedVideo) {
  return {
    path: "/watch",
    query: effectiveListId.value ? { v: video.id, list: effectiveListId.value } : { v: video.id },
  };
}

const activeIndex = computed(() =>
  props.activeVideoId ? props.videos.findIndex((video) => video.id === props.activeVideoId) : -1,
);

const total = computed(() => props.playlist?.videoCount ?? props.videos.length);

const list = useTemplateRef<HTMLElement>("list");
const sentinel = useTemplateRef<HTMLElement>("sentinel");

useInfiniteScroll(
  sentinel,
  () => emit("loadMore"),
  () => props.loadingMore ?? false,
);

/**
 * Keep the current item in view without ever scrolling the page: only nudge the
 * list itself, along whichever axis it scrolls.
 */
watch(
  () => [props.activeVideoId, props.videos.length],
  async () => {
    await nextTick();
    const container = list.value;
    const row = container?.querySelector<HTMLElement>('[data-active="true"]');
    if (!container || !row) return;

    const visible = container.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (props.orientation === "horizontal") {
      if (target.left < visible.left) container.scrollLeft += target.left - visible.left;
      else if (target.right > visible.right) container.scrollLeft += target.right - visible.right;
      return;
    }
    if (target.top < visible.top) container.scrollTop += target.top - visible.top;
    else if (target.bottom > visible.bottom) container.scrollTop += target.bottom - visible.bottom;
  },
  { immediate: true },
);

function thumbnail(video: NormalizedVideo): string {
  return videoThumbnail(video);
}

function thumbnailFallback(video: NormalizedVideo): string {
  return videoThumbnailFallback(video);
}

/** The second line of a row: who published it, and how often it was watched. */
function byline(video: NormalizedVideo): string {
  const views = formatViewCount(video.viewCount);
  return views ? `${video.channel.name} · ${views}` : video.channel.name;
}

/**
 * YouTube names a channel's uploads playlist "Uploads from <channel>", so the
 * channel subtitle would print the same name twice. An ordinary playlist's
 * title says nothing about its channel, so it keeps the subtitle.
 */
const channelLabel = computed(() => {
  const name = props.playlist?.channel.name ?? "";
  if (!name) return "";
  return props.playlist?.title?.includes(name) ? "" : name;
});
</script>

<template>
  <aside
    class="flex flex-col overflow-hidden rounded-lg border bg-card"
    data-testid="playlist-panel"
    :data-orientation="orientation"
  >
    <header class="flex items-start gap-2 border-b px-3 py-2">
      <div class="min-w-0 flex-1">
        <RouterLink
          v-if="playlist?.id"
          :to="`/playlist/${playlist.id}`"
          class="block truncate text-sm font-semibold hover:text-primary"
        >
          {{ playlist.title || "Playlist" }}
        </RouterLink>
        <span v-else class="block truncate text-sm font-semibold">Playlist</span>
        <p class="truncate text-xs text-muted-foreground">
          <template v-if="activeIndex >= 0">{{ activeIndex + 1 }} / {{ total }}</template>
          <template v-else>{{ total }} videos</template>
          <span v-if="channelLabel"> · {{ channelLabel }}</span>
        </p>
      </div>
      <button
        type="button"
        class="-mr-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-label="Hide playlist"
        @click="emit('close')"
      >
        <X :size="16" />
      </button>
    </header>

    <!-- Side column: one video per row. -->
    <ol v-if="orientation === 'vertical'" ref="list" class="min-h-0 flex-1 overflow-y-auto py-1">
      <li v-for="(video, index) in videos" :key="video.id">
        <RouterLink
          :to="watchLocation(video)"
          :data-active="video.id === activeVideoId ? 'true' : undefined"
          :aria-current="video.id === activeVideoId ? 'true' : undefined"
          class="flex w-full items-start gap-2.5 border-l-2 border-transparent px-2 py-2 text-left hover:bg-accent"
          :class="{ 'border-primary bg-accent': video.id === activeVideoId }"
        >
          <span class="mt-6 flex w-4 shrink-0 items-center justify-center text-xs tabular-nums">
            <Play v-if="video.id === activeVideoId" :size="12" class="fill-primary text-primary" />
            <span v-else class="text-muted-foreground">{{ index + 1 }}</span>
          </span>
          <span
            class="relative aspect-video w-32 shrink-0 overflow-hidden rounded bg-muted"
            aria-hidden="true"
          >
            <img
              v-if="video.thumbnails.length"
              :src="thumbnail(video)"
              @error="onThumbnailError($event, thumbnailFallback(video))"
              alt=""
              loading="lazy"
              class="size-full object-cover"
            />
            <span
              v-if="video.duration"
              class="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[10px] font-medium text-white tabular-nums"
            >
              {{ formatDuration(video.duration) }}
            </span>
          </span>
          <span class="min-w-0 flex-1 pt-0.5">
            <span class="line-clamp-2 text-xs leading-snug font-medium">{{ video.title }}</span>
            <span class="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {{ byline(video) }}
            </span>
          </span>
        </RouterLink>
      </li>

      <li v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
      <li v-else-if="loadingMore" class="px-2 py-2">
        <Skeleton class="h-18 w-full" />
      </li>
    </ol>

    <!-- Theater strip: cards scrolling sideways under the player. -->
    <ol v-else ref="list" class="flex gap-2 overflow-x-auto p-2" data-testid="playlist-strip">
      <li v-for="(video, index) in videos" :key="video.id" class="w-48 shrink-0">
        <RouterLink
          :to="watchLocation(video)"
          :data-active="video.id === activeVideoId ? 'true' : undefined"
          :aria-current="video.id === activeVideoId ? 'true' : undefined"
          class="block w-full rounded-md p-1 text-left hover:bg-accent"
          :class="{ 'bg-accent': video.id === activeVideoId }"
        >
          <span class="relative block aspect-video overflow-hidden rounded bg-muted">
            <img
              v-if="video.thumbnails.length"
              :src="thumbnail(video)"
              @error="onThumbnailError($event, thumbnailFallback(video))"
              alt=""
              loading="lazy"
              class="size-full object-cover"
            />
            <span
              class="absolute top-1 left-1 flex h-5 min-w-5 items-center justify-center rounded bg-black/75 px-1 text-[10px] font-medium text-white tabular-nums"
            >
              <Play
                v-if="video.id === activeVideoId"
                :size="11"
                class="fill-primary text-primary"
              />
              <template v-else>{{ index + 1 }}</template>
            </span>
            <span
              v-if="video.duration"
              class="absolute right-1 bottom-1 rounded bg-black/80 px-1 text-[10px] font-medium text-white tabular-nums"
            >
              {{ formatDuration(video.duration) }}
            </span>
          </span>
          <span
            class="mt-1 line-clamp-2 text-xs leading-snug font-medium"
            :class="{ 'text-primary': video.id === activeVideoId }"
          >
            {{ video.title }}
          </span>
          <span class="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {{ byline(video) }}
          </span>
        </RouterLink>
      </li>

      <li
        v-if="continuation && !loadingMore"
        ref="sentinel"
        class="w-1 shrink-0"
        aria-hidden="true"
      />
      <li v-else-if="loadingMore" class="w-48 shrink-0">
        <Skeleton class="aspect-video w-full" />
      </li>
    </ol>

    <footer
      v-if="!videos.length"
      class="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground"
    >
      <ListVideo :size="14" /> Loading playlist…
    </footer>
  </aside>
</template>
