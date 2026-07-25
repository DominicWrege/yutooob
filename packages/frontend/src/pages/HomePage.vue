<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import type { NormalizedVideo } from "@/types";
import VideoGrid from "@/components/video/VideoGrid.vue";

const route = useRoute();
const { search } = useYouTube();

const videos = ref<NormalizedVideo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

async function loadVideos() {
  loading.value = true;
  error.value = null;
  try {
    const q = (route.query.q as string) || "";
    if (q) {
      const result = await search(q);
      videos.value = result.items;
    } else {
      // Default: show trending (via search with empty query fallback)
      const result = await search("trending");
      videos.value = result.items;
    }
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

watch(() => route.query.q, loadVideos, { immediate: true });
</script>

<template>
  <div class="p-4">
    <h1 v-if="route.query.q" class="text-xl font-semibold mb-4">
      Results for "{{ route.query.q }}"
    </h1>
    <h1 v-else class="text-xl font-semibold mb-4">Trending</h1>

    <p v-if="error" class="text-destructive">{{ error }}</p>
    <VideoGrid :videos="videos" :loading="loading" />
  </div>
</template>
