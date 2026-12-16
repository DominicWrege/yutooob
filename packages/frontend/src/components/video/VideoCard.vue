<script setup lang="ts">
import { computed } from "vue";
import type { NormalizedVideo } from "@/types";
import { channelVideosPlaylistId } from "@/lib/channel";
import { formatDuration, formatViewCount, formatRelativeDate } from "@/lib/utils";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";

const props = defineProps<{
  video: NormalizedVideo;
  hideChannel?: boolean;
  /** Playlist this card belongs to, when the surrounding grid knows one. */
  listId?: string;
  /**
   * Derive a transient queue from the video's own channel. Used where the grid
   * mixes channels (search results, the subscription feed): the playlist is not
   * one grid-wide playlist but one per card.
   */
  autoPlaylist?: boolean;
}>();

/**
 * Where the card links. A card shown inside a playlist carries the playlist id,
 * so the watch page can offer previous/next within that playlist. With
 * `autoPlaylist` the queue is the card's channel video playlist instead; an
 * explicit `listId` always wins, so playlist pages keep their own queue.
 */
const playlistId = computed(
  () =>
    props.listId ??
    (props.autoPlaylist ? channelVideosPlaylistId(props.video.channel.id) : undefined),
);

function watchLocation(videoId: string) {
  return {
    path: "/watch",
    query: playlistId.value ? { v: videoId, list: playlistId.value } : { v: videoId },
  };
}

function bestThumbnail(video: NormalizedVideo): string {
  const thumbnail = video.thumbnails[video.thumbnails.length - 1]?.url;
  // Older popular/history snapshots were stored before watch metadata included
  // its thumbnail; the video id still resolves the standard YouTube still.
  return thumbnail || `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/hqdefault.jpg`;
}
</script>

<template>
  <article class="group">
    <RouterLink :to="watchLocation(video.id)" class="block">
      <div class="relative overflow-hidden rounded-lg">
        <AspectRatio :ratio="16 / 9">
          <img
            :src="bestThumbnail(video)"
            :alt="video.title"
            class="w-full h-full object-cover transition-transform group-hover:scale-105"
            loading="lazy"
          />
        </AspectRatio>
        <Badge v-if="video.duration" variant="secondary" class="absolute bottom-1 right-1 text-xs">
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
        <p v-if="video.watchedAt" class="text-xs text-muted-foreground">
          Watched
          <time :datetime="video.watchedAt">{{ formatRelativeDate(video.watchedAt) }}</time>
        </p>
        <p v-if="video.instanceViews !== undefined" class="text-xs text-muted-foreground">
          {{ video.instanceViews }} {{ video.instanceViews === 1 ? "view" : "views" }} on this
          instance
        </p>
      </div>
    </div>
  </article>
</template>
