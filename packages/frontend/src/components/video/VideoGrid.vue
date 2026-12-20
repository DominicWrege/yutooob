<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import { useElementSize } from "@vueuse/core";
import { useSettingsStore } from "@/stores/settings";
import type { NormalizedVideo } from "@/types";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoCard from "./VideoCard.vue";

defineProps<{
  videos: NormalizedVideo[];
  loading?: boolean;
  hideChannel?: boolean;
  /** Playlist these cards belong to, for previous/next on the watch page. */
  listId?: string;
  /** Give every card its own channel uploads queue (mixed-channel grids). */
  autoPlaylist?: boolean;
}>();

const settings = useSettingsStore();

/**
 * Rows are sized from the width they are given rather than from breakpoints: a
 * card is never narrower than 280 px and a row never holds more than five, so a
 * narrow window drops columns instead of shrinking cards into slivers. Wide
 * windows stop growing cards at 380 px — the grid itself is capped at five of
 * those plus the gaps and its own padding, and centres that block — so the
 * surplus becomes margin, not a sixth column or a wall of oversized thumbnails.
 */
const GAP_PX = 16;
const PADDING_PX = 16;
const MIN_CARD_WIDTH = 280;
const MAX_CARD_WIDTH = 380;
const MAX_COLUMNS = 5;
const MAX_GRID_WIDTH = MAX_COLUMNS * MAX_CARD_WIDTH + (MAX_COLUMNS - 1) * GAP_PX + 2 * PADDING_PX;

const grid = useTemplateRef<HTMLElement>("grid");
// `useElementSize` reports the content box, i.e. the width inside the grid's own
// padding — exactly the space the tracks divide up.
const { width } = useElementSize(grid);
const columns = computed(() =>
  Math.max(
    1,
    Math.min(MAX_COLUMNS, Math.floor((width.value + GAP_PX) / (MIN_CARD_WIDTH + GAP_PX))),
  ),
);
const gridStyle = computed(() => ({
  gridTemplateColumns: `repeat(${columns.value}, minmax(0, 1fr))`,
  columnGap: `${GAP_PX}px`,
  rowGap: `${GAP_PX}px`,
  maxWidth: `${MAX_GRID_WIDTH}px`,
}));
</script>

<template>
  <div ref="grid" class="mx-auto grid p-4" :style="gridStyle">
    <template v-if="loading">
      <div v-for="i in 12" :key="i" class="space-y-2">
        <Skeleton class="aspect-video rounded-lg" />
        <Skeleton class="h-4 w-3/4" />
        <Skeleton class="h-3 w-1/2" />
      </div>
    </template>
    <VideoCard
      v-for="video in videos"
      :key="video.id"
      :video="video"
      :hide-channel="hideChannel"
      :list-id="listId"
      :auto-playlist="autoPlaylist && settings.player.autoPlaylist"
    />
  </div>
</template>
