<script setup lang="ts">
import type { NormalizedVideo } from "@/types";
import VideoCard from "./VideoCard.vue";

defineProps<{ videos: NormalizedVideo[]; loading?: boolean }>();
</script>

<template>
  <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 p-4">
    <template v-if="loading">
      <div v-for="i in 12" :key="i" class="space-y-2">
        <div class="aspect-video rounded-lg bg-muted animate-pulse" />
        <div class="h-4 w-3/4 rounded bg-muted animate-pulse" />
        <div class="h-3 w-1/2 rounded bg-muted animate-pulse" />
      </div>
    </template>
    <VideoCard v-for="video in videos" :key="video.id" :video="video" />
  </div>
</template>
