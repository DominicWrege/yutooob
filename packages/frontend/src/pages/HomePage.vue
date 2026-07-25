<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";

const { search } = useYouTube();

const videos = ref<NormalizedVideo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  loading.value = true;
  try {
    const result = await search("trending");
    videos.value = result.items;
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="p-4">
    <h1 class="text-xl font-semibold mb-4">Trending</h1>
    <p v-if="error" class="text-destructive">{{ error }}</p>
    <VideoGrid :videos="videos" :loading="loading" />
  </div>
</template>
