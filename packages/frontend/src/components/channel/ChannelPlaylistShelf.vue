<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedPlaylist } from "@/types";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import PlaylistCard from "@/components/channel/PlaylistCard.vue";

const props = defineProps<{ channelId: string }>();

const { getChannelPlaylists } = useYouTube();
const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedPlaylist>((cursor) => getChannelPlaylists(props.channelId, cursor));

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

onMounted(load);
</script>

<template>
  <p v-if="error" class="px-1 text-sm text-destructive">{{ error }}</p>

  <div
    class="flex gap-4 overflow-x-auto pb-2 [scrollbar-width:thin]"
    data-testid="channel-playlist-shelf"
  >
    <template v-if="loading">
      <div v-for="i in 4" :key="i" class="w-64 shrink-0 space-y-2">
        <Skeleton class="aspect-video rounded-lg" />
        <Skeleton class="h-4 w-3/4" />
        <Skeleton class="h-3 w-1/3" />
      </div>
    </template>

    <div v-for="playlist in items" :key="playlist.id" class="w-64 shrink-0">
      <PlaylistCard :playlist="playlist" hide-channel />
    </div>

    <div v-if="loadingMore" class="flex w-16 shrink-0 items-center justify-center">
      <div
        class="size-5 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent"
      />
    </div>

    <div
      v-if="continuation && !loadingMore"
      ref="sentinel"
      class="w-1 shrink-0"
      aria-hidden="true"
    />
  </div>

  <p v-if="!loading && !error && items.length === 0" class="px-1 text-sm text-muted-foreground">
    No playlists on this channel.
  </p>
</template>
