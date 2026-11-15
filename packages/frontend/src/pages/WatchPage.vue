<script setup lang="ts">
import { ref, watch, useTemplateRef, nextTick } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import { useYoutubePlayer } from "@/composables/useYoutubePlayer";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import type { NormalizedVideoDetails } from "@/types";
import { formatViewCount, formatRelativeDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import SubscribeButton from "@/components/channel/SubscribeButton.vue";
import VideoDescription from "@/components/video/VideoDescription.vue";
import RelatedVideos from "@/components/video/RelatedVideos.vue";
import CommentSection from "@/components/video/CommentSection.vue";
import PlaybackErrorOverlay from "@/components/video/PlaybackErrorOverlay.vue";

const route = useRoute();
const { getVideo } = useYouTube();

const video = ref<NormalizedVideoDetails | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

useDocumentTitle(() => video.value?.title);

const playerContainer = useTemplateRef<HTMLElement>("playerContainer");
const {
  error: playerError,
  errorReport: playerErrorReport,
  state: playerState,
  loadVideo: loadPlayer,
} = useYoutubePlayer(playerContainer);

async function loadVideo() {
  const id = route.query.v as string;
  if (!id) return;
  loading.value = true;
  error.value = null;
  try {
    const data = await getVideo(id);
    video.value = data;
    loading.value = false;
    await nextTick();
    loadPlayer(id);
  } catch (e: any) {
    error.value = e.message;
    loading.value = false;
  }
}

watch(() => route.query.v, loadVideo, { immediate: true });
</script>

<template>
  <div v-if="loading" class="p-4 space-y-4">
    <Skeleton class="aspect-video rounded-lg" />
    <Skeleton class="h-6 w-3/4" />
    <Skeleton class="h-4 w-1/4" />
  </div>

  <div v-else-if="error" class="p-4 text-destructive">{{ error }}</div>

  <div v-else-if="video" class="px-4 py-4">
    <!-- The player is the page, like YouTube's theater mode: the metadata,
         the recommendation shelf and the comments flow underneath at the same
         width instead of squeezing the video into a column. -->
    <div class="relative aspect-video rounded-lg overflow-hidden bg-black">
      <div id="player-container" ref="playerContainer" class="w-full h-full" />
      <div
        v-if="playerState === 'loading'"
        class="absolute inset-0 flex items-center justify-center bg-black/60"
      >
        <div class="animate-spin w-8 h-8 border-2 border-white border-t-transparent rounded-full" />
      </div>
      <PlaybackErrorOverlay v-if="playerError" :message="playerError" :report="playerErrorReport" />
    </div>

    <!-- Metadata -->
    <h1 class="text-xl font-bold mt-4">{{ video.title }}</h1>
    <div class="flex flex-wrap items-center gap-3 mt-3">
      <RouterLink
        :to="`/channel/${video.channel.id}`"
        class="flex items-center gap-2 text-sm font-medium hover:text-primary min-w-0"
      >
        <img
          v-if="video.channel.thumbnails.length"
          :src="video.channel.thumbnails[0]?.url"
          alt=""
          class="size-8 rounded-full object-cover bg-muted"
        />
        <span class="truncate">{{ video.channel.name }}</span>
      </RouterLink>
      <Badge variant="secondary" v-if="video.isLive">LIVE</Badge>
      <SubscribeButton v-if="video.channel.id" :channel="video.channel" size="sm" />
    </div>
    <p class="text-sm text-muted-foreground mt-1">
      {{ formatViewCount(video.viewCount) }}
      <span v-if="video.publishedAt"> · {{ formatRelativeDate(video.publishedAt) }}</span>
    </p>

    <VideoDescription :description="video.description" />

    <RelatedVideos :video-id="video.id" />

    <CommentSection :video-id="video.id" />
  </div>

  <div v-else class="p-4 text-muted-foreground">No video selected.</div>
</template>
