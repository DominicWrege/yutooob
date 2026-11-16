<script setup lang="ts">
import type { NormalizedVideo } from "@/types";
import { formatDuration, formatViewCount, formatRelativeDate } from "@/lib/utils";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";

const props = defineProps<{ video: NormalizedVideo; hideChannel?: boolean; listId?: string }>();

/**
 * Where the card links. A card shown inside a playlist carries the playlist id,
 * so the watch page can offer previous/next within that playlist.
 */
function watchLocation(videoId: string) {
  return {
    path: "/watch",
    query: props.listId ? { v: videoId, list: props.listId } : { v: videoId },
  };
}

function bestThumbnail(thumbnails: { url: string }[]) {
  return thumbnails[thumbnails.length - 1]?.url ?? "";
}
</script>

<template>
  <article class="group">
    <RouterLink :to="watchLocation(video.id)" class="block">
      <div class="relative overflow-hidden rounded-lg">
        <AspectRatio :ratio="16 / 9">
          <img
            :src="bestThumbnail(video.thumbnails)"
            :alt="video.title"
            class="w-full h-full object-cover transition-transform group-hover:scale-105"
            loading="lazy"
          />
        </AspectRatio>
        <Badge variant="secondary" class="absolute bottom-1 right-1 text-xs">
          {{ formatDuration(video.duration) }}
        </Badge>
      </div>
    </RouterLink>

    <div class="mt-2 flex gap-2">
      <div class="flex-1 min-w-0">
        <RouterLink :to="watchLocation(video.id)" class="block">
          <h3 class="text-sm font-medium leading-snug line-clamp-2">{{ video.title }}</h3>
        </RouterLink>
        <!-- The channel link sits beside the video link rather than inside it:
             nested anchors are invalid and would steal the card click. Watch-page
             recommendations name their channel without exposing its id, so fall
             back to plain text instead of linking to an empty channel page. -->
        <RouterLink
          v-if="!hideChannel && video.channel.id"
          :to="`/channel/${video.channel.id}`"
          class="block text-xs text-muted-foreground mt-1 truncate hover:text-foreground"
        >
          {{ video.channel.name }}
        </RouterLink>
        <p
          v-else-if="!hideChannel && video.channel.name"
          class="text-xs text-muted-foreground mt-1 truncate"
        >
          {{ video.channel.name }}
        </p>
        <p class="text-xs text-muted-foreground">
          {{ formatViewCount(video.viewCount) }}
          <span v-if="video.publishedAt"> · {{ formatRelativeDate(video.publishedAt) }}</span>
        </p>
      </div>
    </div>
  </article>
</template>
