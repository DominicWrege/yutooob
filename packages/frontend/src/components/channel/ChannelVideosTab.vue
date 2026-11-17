<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";
import { channelUploadsPlaylistId } from "@/lib/channel";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

const props = defineProps<{ channelId: string }>();

/**
 * A channel already has exactly the queue this page wants: its uploads
 * playlist. Passing it with every card opens the watch page in a transient
 * channel queue — the clicked video marked, previous and next walking the rest.
 */
const uploadsListId = computed(() => channelUploadsPlaylistId(props.channelId));

const { getChannelVideos } = useYouTube();
const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedVideo>((cursor) => getChannelVideos(props.channelId, cursor));

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

onMounted(load);
</script>

<template>
  <p v-if="error" class="px-4 pb-4 text-sm text-destructive">{{ error }}</p>
  <VideoGrid :videos="items" :loading="loading" hide-channel :list-id="uploadsListId" />

  <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
  <div v-else-if="loadingMore" class="flex justify-center p-4">
    <Skeleton class="h-8 w-32" />
  </div>
</template>
