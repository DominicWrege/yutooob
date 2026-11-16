<script setup lang="ts">
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { ListVideo, Play, X } from "@lucide/vue";
import type { NormalizedPlaylistDetails, NormalizedVideo } from "@/types";
import { formatDuration } from "@/lib/utils";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

/**
 * The playlist a video was opened from, with the current item marked. Rendered
 * beside the player on wide screens and under it on narrow ones; the list keeps
 * its own scroll so a long playlist does not push the page around.
 */
const props = defineProps<{
  playlist: NormalizedPlaylistDetails | null;
  videos: NormalizedVideo[];
  activeVideoId: string | null;
  continuation?: string | null;
  loadingMore?: boolean;
}>();

const emit = defineEmits<{
  select: [video: NormalizedVideo];
  close: [];
  loadMore: [];
}>();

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
 * list itself when the row sits outside it.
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
    if (target.top < visible.top) container.scrollTop += target.top - visible.top;
    else if (target.bottom > visible.bottom) container.scrollTop += target.bottom - visible.bottom;
  },
  { immediate: true },
);

function thumbnail(video: NormalizedVideo): string {
  return video.thumbnails.at(-1)?.url ?? "";
}
</script>

<template>
  <aside
    class="flex flex-col overflow-hidden rounded-lg border bg-card"
    data-testid="playlist-panel"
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
          <template v-if="activeIndex >= 0"> {{ activeIndex + 1 }} / {{ total }} </template>
          <template v-else>{{ total }} videos</template>
          <span v-if="playlist?.channel.name"> · {{ playlist.channel.name }}</span>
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

    <ol ref="list" class="min-h-0 flex-1 overflow-y-auto py-1">
      <li v-for="(video, index) in videos" :key="video.id">
        <button
          type="button"
          :data-active="video.id === activeVideoId ? 'true' : undefined"
          :aria-current="video.id === activeVideoId ? 'true' : undefined"
          class="flex w-full items-start gap-2 border-l-2 border-transparent px-1.5 py-1.5 text-left hover:bg-accent"
          :class="{ 'border-primary bg-accent': video.id === activeVideoId }"
          @click="emit('select', video)"
        >
          <span class="mt-3 flex w-4 shrink-0 items-center justify-center text-xs tabular-nums">
            <Play v-if="video.id === activeVideoId" :size="12" class="fill-primary text-primary" />
            <span v-else class="text-muted-foreground">{{ index + 1 }}</span>
          </span>
          <span
            class="relative aspect-video w-24 shrink-0 overflow-hidden rounded bg-muted"
            aria-hidden="true"
          >
            <img
              v-if="video.thumbnails.length"
              :src="thumbnail(video)"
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
              {{ video.channel.name }}
            </span>
          </span>
        </button>
      </li>

      <li v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
      <li v-else-if="loadingMore" class="px-2 py-2">
        <Skeleton class="h-14 w-full" />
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
