<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { ListVideo } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedPlaylist } from "@/types";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
  <p v-if="error" class="px-4 pb-4 text-sm text-destructive">{{ error }}</p>

  <Empty v-else-if="!loading && items.length === 0" class="m-4 w-auto">
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <ListVideo />
      </EmptyMedia>
      <EmptyTitle class="text-base">No playlists on this channel</EmptyTitle>
      <EmptyDescription>This channel has not created any playlists yet.</EmptyDescription>
    </EmptyHeader>
  </Empty>

  <div
    v-if="items.length || loading"
    class="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
  >
    <template v-if="loading">
      <div v-for="i in 8" :key="i" class="space-y-2">
        <Skeleton class="aspect-video rounded-lg" />
        <Skeleton class="h-4 w-3/4" />
        <Skeleton class="h-3 w-1/3" />
      </div>
    </template>
    <PlaylistCard v-for="playlist in items" :key="playlist.id" :playlist="playlist" />
  </div>

  <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
  <div v-else-if="loadingMore" class="flex justify-center p-4">
    <Skeleton class="h-8 w-32" />
  </div>
</template>
