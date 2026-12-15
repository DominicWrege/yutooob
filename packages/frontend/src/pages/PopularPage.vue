<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";

useDocumentTitle("Popular");

const { getPopular } = useYouTube();
const videos = ref<NormalizedVideo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  loading.value = true;
  error.value = null;
  try {
    const result = await getPopular();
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
    <h1 class="text-xl font-semibold">Popular on this instance</h1>
    <p class="mt-1 mb-4 text-sm text-muted-foreground">
      Videos watched most often through this server.
    </p>
    <p v-if="error" class="text-destructive">{{ error }}</p>
    <p v-else-if="!loading && videos.length === 0" class="text-sm text-muted-foreground">
      Nothing has been watched on this instance yet.
    </p>
    <VideoGrid :videos="videos" :loading="loading" auto-playlist />
  </div>
</template>
