<script setup lang="ts">
import type { NormalizedVideo } from "@/types";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoCard from "./VideoCard.vue";

defineProps<{
  videos: NormalizedVideo[];
  loading?: boolean;
  hideChannel?: boolean;
  /** Playlist these cards belong to, for previous/next on the watch page. */
  listId?: string;
}>();
</script>

<template>
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 p-4">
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
    />
  </div>
</template>
