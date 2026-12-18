<script setup lang="ts">
import { shallowRef, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { ListVideo } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import type { NormalizedPlaylistDetails, NormalizedVideo } from "@/types";
import { formatCompactNumber, formatRelativeDate } from "@/lib/utils";
import { largestThumbnail, onThumbnailError, playlistThumbnail } from "@/lib/thumbnail";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import VideoGrid from "@/components/video/VideoGrid.vue";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

const route = useRoute();
const { getPlaylist } = useYouTube();

const playlist = shallowRef<NormalizedPlaylistDetails | null>(null);

useDocumentTitle(() => playlist.value?.title);

function playlistId(): string | undefined {
  return route.params.id as string | undefined;
}

function fetchPage(cursor?: string) {
  const id = playlistId();
  if (!id) throw new Error("No playlist selected");

  return getPlaylist(id, cursor).then((page) => {
    // A header for a playlist we already navigated away from is stale.
    if (playlistId() === id) playlist.value = page.playlist;
    return page;
  });
}

const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedVideo>(fetchPage);

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

watch(
  () => route.params.id as string | undefined,
  (id) => {
    if (id) void load();
  },
  { immediate: true },
);

function cover(thumbnails: NormalizedPlaylistDetails["thumbnails"]): string {
  return playlistThumbnail(thumbnails);
}
</script>

<template>
  <div>
    <div v-if="loading && !playlist" class="space-y-4 p-4">
      <div class="flex flex-col gap-4 sm:flex-row">
        <Skeleton class="aspect-video w-full rounded-lg sm:w-64" />
        <div class="flex-1 space-y-2">
          <Skeleton class="h-6 w-2/3" />
          <Skeleton class="h-4 w-1/3" />
          <Skeleton class="h-4 w-1/4" />
        </div>
      </div>
    </div>

    <p v-else-if="error" class="p-4 text-destructive">{{ error }}</p>

    <template v-else-if="playlist">
      <div class="flex flex-col gap-4 p-4 sm:flex-row">
        <img
          :src="cover(playlist.thumbnails)"
          @error="onThumbnailError($event, largestThumbnail(playlist.thumbnails))"
          :alt="playlist.title"
          class="aspect-video w-full rounded-lg bg-muted object-cover sm:w-64"
        />
        <div class="min-w-0 flex-1">
          <h1 class="text-xl font-bold">{{ playlist.title }}</h1>
          <RouterLink
            v-if="playlist.channel.id"
            :to="`/channel/${playlist.channel.id}`"
            class="mt-1 block text-sm font-medium hover:text-primary"
          >
            {{ playlist.channel.name }}
          </RouterLink>
          <p class="mt-1 text-sm text-muted-foreground">
            <ListVideo :size="14" class="mr-1 inline align-[-2px]" />
            {{ formatCompactNumber(playlist.videoCount) || "0" }} videos
            <span v-if="playlist.viewCount">
              · {{ formatCompactNumber(playlist.viewCount) }} views</span
            >
            <span v-if="playlist.lastUpdated">
              · updated {{ formatRelativeDate(playlist.lastUpdated) }}</span
            >
          </p>
          <p
            v-if="playlist.description"
            class="mt-2 text-sm whitespace-pre-wrap break-words line-clamp-3"
          >
            {{ playlist.description }}
          </p>
        </div>
      </div>

      <Empty v-if="!loading && items.length === 0" class="m-4 w-auto">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListVideo />
          </EmptyMedia>
          <EmptyTitle class="text-base">This playlist is empty</EmptyTitle>
          <EmptyDescription>Videos added to this playlist will appear here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
      <VideoGrid
        v-if="items.length || loading"
        :videos="items"
        :loading="loading"
        hide-channel
        :list-id="playlistId()"
      />

      <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
      <div v-else-if="loadingMore" class="flex justify-center p-4">
        <Skeleton class="h-8 w-32" />
      </div>
    </template>

    <div v-else class="p-4 text-muted-foreground">No playlist selected.</div>
  </div>
</template>
