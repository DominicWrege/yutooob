<script setup lang="ts">
import { ref, useTemplateRef } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

const { search } = useYouTube();

const videos = ref<NormalizedVideo[]>([]);
const continuation = ref<string | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const error = ref<string | null>(null);

async function load(): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const result = await search("trending");
    videos.value = result.items;
    continuation.value = result.continuation ?? null;
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  if (!continuation.value || loadingMore.value) return;
  loadingMore.value = true;
  try {
    const result = await search("trending", continuation.value);
    videos.value = [...videos.value, ...result.items];
    continuation.value = result.continuation ?? null;
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loadingMore.value = false;
  }
}

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

void load();
</script>

<template>
  <div class="p-4">
    <h1 class="text-xl font-semibold mb-4">Trending</h1>
    <p v-if="error" class="text-destructive">{{ error }}</p>
    <VideoGrid :videos="videos" :loading="loading" />

    <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
    <div v-else-if="loadingMore" class="flex justify-center p-4">
      <Skeleton class="h-8 w-32" />
    </div>
  </div>
</template>
