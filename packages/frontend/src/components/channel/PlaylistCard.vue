<script setup lang="ts">
import { computed } from "vue";
import { ListVideo, Play } from "@lucide/vue";
import type { NormalizedPlaylist } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import { largestThumbnail, onThumbnailError, playlistThumbnail } from "@/lib/thumbnail";

const props = defineProps<{ playlist: NormalizedPlaylist; hideChannel?: boolean }>();

const thumbnail = computed(() => {
  return playlistThumbnail(props.playlist.thumbnails);
});
</script>

<template>
  <article class="group">
    <RouterLink :to="`/playlist/${playlist.id}`" class="block">
      <div class="relative overflow-hidden rounded-lg bg-muted">
        <div class="aspect-video">
          <img
            :src="thumbnail"
            @error="onThumbnailError($event, largestThumbnail(playlist.thumbnails))"
            :alt="playlist.title"
            class="h-full w-full object-cover transition-transform group-hover:scale-105"
            loading="lazy"
          />
        </div>
        <!-- The list icon matches YouTube's "this is a playlist" badge. -->
        <span
          class="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-medium text-white"
        >
          <ListVideo :size="12" />
          {{ formatCompactNumber(playlist.videoCount) || "0" }}
        </span>
        <div
          class="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"
        >
          <Play :size="28" fill="currentColor" class="text-white" />
        </div>
      </div>
      <h3 class="mt-2 text-sm font-medium leading-snug line-clamp-2">{{ playlist.title }}</h3>
    </RouterLink>
    <!-- Sibling anchor, not nested: anchors cannot contain anchors. -->
    <RouterLink
      v-if="!hideChannel && playlist.channel.id"
      :to="`/channel/${playlist.channel.id}`"
      class="mt-1 block truncate text-xs text-muted-foreground hover:text-foreground"
    >
      {{ playlist.channel.name }}
    </RouterLink>
  </article>
</template>
