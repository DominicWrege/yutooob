<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import type { NormalizedVideoDetails } from "@/types";
import { formatViewCount, formatRelativeDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { AspectRatio } from "@/components/ui/aspect-ratio";

const route = useRoute();
const { getVideo } = useYouTube();

const video = ref<NormalizedVideoDetails | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function loadVideo() {
  const id = route.query.v as string;
  if (!id) return;
  loading.value = true;
  error.value = null;
  try {
    video.value = await getVideo(id);
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

watch(() => route.query.v, loadVideo, { immediate: true });

function bestThumbnail(thumbnails: { url: string }[]) {
  return thumbnails[thumbnails.length - 1]?.url ?? "";
}
</script>

<template>
  <div v-if="loading" class="p-4 space-y-4">
    <div class="aspect-video bg-muted animate-pulse rounded-lg" />
    <div class="h-6 w-3/4 bg-muted animate-pulse rounded" />
    <div class="h-4 w-1/4 bg-muted animate-pulse rounded" />
  </div>

  <div v-else-if="error" class="p-4 text-destructive">{{ error }}</div>

  <div v-else-if="video" class="p-4 max-w-5xl">
    <!-- Player placeholder -->
    <AspectRatio :ratio="16 / 9" class="rounded-lg overflow-hidden bg-black">
      <img
        :src="bestThumbnail(video.thumbnails)"
        :alt="video.title"
        class="w-full h-full object-contain"
      />
      <div class="absolute inset-0 flex items-center justify-center">
        <div class="text-white/60 text-6xl">▶</div>
      </div>
    </AspectRatio>

    <!-- Metadata -->
    <h1 class="text-xl font-bold mt-4">{{ video.title }}</h1>
    <div class="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
      <span>{{ video.channel.name }}</span>
      <Badge variant="secondary" v-if="video.isLive">LIVE</Badge>
    </div>
    <p class="text-sm text-muted-foreground mt-1">
      {{ formatViewCount(video.viewCount) }}
      <span v-if="video.publishedAt"> · {{ formatRelativeDate(video.publishedAt) }}</span>
    </p>
  </div>

  <div v-else class="p-4 text-muted-foreground">No video selected.</div>
</template>
