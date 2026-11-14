<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import type { NormalizedChannel, NormalizedVideo } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import SubscribeButton from "@/components/channel/SubscribeButton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const route = useRoute();
const { getChannel, getChannelVideos } = useYouTube();

const channel = ref<NormalizedChannel | null>(null);
const videos = ref<NormalizedVideo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

async function load(id: string): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    const [details, listing] = await Promise.all([getChannel(id), getChannelVideos(id)]);
    channel.value = details;
    videos.value = listing.items;
  } catch (e: any) {
    error.value = e.message;
    channel.value = null;
    videos.value = [];
  } finally {
    loading.value = false;
  }
}

watch(
  () => route.params.id as string | undefined,
  (id) => {
    if (id) void load(id);
  },
  { immediate: true },
);

function bestImage(images: { url: string }[] | undefined): string {
  return images?.[0]?.url ?? "";
}
</script>

<template>
  <div v-if="loading" class="p-4 space-y-4">
    <div class="h-32 rounded-lg bg-muted animate-pulse" />
    <div class="flex items-center gap-4">
      <div class="size-20 rounded-full bg-muted animate-pulse" />
      <div class="space-y-2">
        <div class="h-6 w-48 rounded bg-muted animate-pulse" />
        <div class="h-4 w-32 rounded bg-muted animate-pulse" />
      </div>
    </div>
  </div>

  <div v-else-if="error" class="p-4 text-destructive">{{ error }}</div>

  <div v-else-if="channel">
    <div class="relative h-32 sm:h-40 bg-gradient-to-r from-muted to-muted/40 overflow-hidden">
      <img
        v-if="channel.banner.length"
        :src="bestImage(channel.banner)"
        alt=""
        class="w-full h-full object-cover"
      />
    </div>

    <div class="px-4 pb-2">
      <div class="flex flex-col sm:flex-row sm:items-center gap-4 -mt-10">
        <img
          :src="bestImage(channel.thumbnails)"
          :alt="channel.name"
          class="size-20 rounded-full border-4 border-background object-cover bg-muted"
        />
        <div class="flex-1 min-w-0 sm:pt-10">
          <h1 class="text-xl font-bold truncate">{{ channel.name }}</h1>
          <p class="text-sm text-muted-foreground">
            <span v-if="channel.handle">{{ channel.handle }} · </span>
            {{ formatCompactNumber(channel.subscriberCount) }} subscribers
            <span v-if="channel.videoCount">
              · {{ formatCompactNumber(channel.videoCount) }} videos</span
            >
          </p>
        </div>
        <div class="sm:pt-10">
          <SubscribeButton :channel="channel" />
        </div>
      </div>

      <p v-if="channel.description" class="text-sm text-muted-foreground mt-4 line-clamp-3">
        {{ channel.description }}
      </p>
    </div>

    <h2 class="px-4 pt-4 text-lg font-semibold">Videos</h2>
    <VideoGrid :videos="videos" />
  </div>
</template>
