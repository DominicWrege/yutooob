<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from "vue";
import { Video } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { useSettingsStore } from "@/stores/settings";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";
import { channelVideosPlaylistId } from "@/lib/channel";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

const props = defineProps<{ channelId: string }>();

const settings = useSettingsStore();

/**
 * A channel already has exactly the queue this page wants: its video playlist.
 * Passing it with every card opens the watch page in a transient channel queue —
 * the clicked video marked, previous and next walking the rest.
 */
const videosListId = computed(() =>
  settings.player.autoPlaylist ? channelVideosPlaylistId(props.channelId) : undefined,
);

const { getChannelVideos } = useYouTube();
const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedVideo>((cursor) => getChannelVideos(props.channelId, cursor));

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

onMounted(load);
</script>

<template>
  <p v-if="error" class="px-4 pb-4 text-sm text-destructive">{{ error }}</p>
  <Empty v-else-if="!loading && items.length === 0" class="m-4 w-auto">
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <Video />
      </EmptyMedia>
      <EmptyTitle class="text-base">No videos on this channel</EmptyTitle>
      <EmptyDescription>This channel has not posted any videos yet.</EmptyDescription>
    </EmptyHeader>
  </Empty>
  <VideoGrid
    v-if="items.length || loading"
    :videos="items"
    :loading="loading"
    hide-channel
    :list-id="videosListId"
  />

  <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
  <div v-else-if="loadingMore" class="flex justify-center p-4">
    <Skeleton class="h-8 w-32" />
  </div>
</template>
