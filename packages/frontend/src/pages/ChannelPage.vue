<script setup lang="ts">
import { ref, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { isExpiredCursor } from "@/lib/api";
import type { NormalizedChannel, NormalizedVideo } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import SubscribeButton from "@/components/channel/SubscribeButton.vue";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const route = useRoute();
const { getChannel, getChannelVideos } = useYouTube();

const channel = ref<NormalizedChannel | null>(null);
const videos = ref<NormalizedVideo[]>([]);
const continuation = ref<string | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const error = ref<string | null>(null);

function channelId(): string | undefined {
  return route.params.id as string | undefined;
}

async function load(id: string): Promise<void> {
  loading.value = true;
  error.value = null;
  videos.value = [];
  continuation.value = null;
  try {
    const [details, listing] = await Promise.all([getChannel(id), getChannelVideos(id)]);
    channel.value = details;
    videos.value = listing.items;
    continuation.value = listing.continuation ?? null;
  } catch (e: any) {
    error.value = e.message;
    channel.value = null;
  } finally {
    loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  const id = channelId();
  if (!id || !continuation.value || loadingMore.value) return;

  loadingMore.value = true;
  try {
    const listing = await getChannelVideos(id, continuation.value);
    // The channel may have changed under us; drop a stale page.
    if (channelId() !== id) return;
    videos.value = [...videos.value, ...listing.items];
    continuation.value = listing.continuation ?? null;
  } catch (e: any) {
    if (isExpiredCursor(e)) {
      continuation.value = null; // stop paging rather than retry a dead cursor
    } else {
      error.value = e.message;
    }
  } finally {
    loadingMore.value = false;
  }
}

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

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
    <Skeleton class="h-32 rounded-lg" />
    <div class="flex items-center gap-4">
      <Skeleton class="size-20 rounded-full" />
      <div class="space-y-2">
        <Skeleton class="h-6 w-48" />
        <Skeleton class="h-4 w-32" />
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
    <VideoGrid :videos="videos" hide-channel />

    <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
    <div v-else-if="loadingMore" class="flex justify-center p-4">
      <Skeleton class="h-8 w-32" />
    </div>
  </div>
</template>
