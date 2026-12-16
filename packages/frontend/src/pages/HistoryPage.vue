<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useYouTube } from "@/composables/useYouTube";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { usePagedList } from "@/composables/usePagedList";
import type { NormalizedVideo } from "@/types";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const auth = useAuthStore();
const { getHistory } = useYouTube();

useDocumentTitle("History");

const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedVideo>((cursor) => getHistory(cursor));

onMounted(async () => {
  if (!auth.loaded) await auth.fetchMe();
  if (auth.isAuthenticated) void load();
});

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);
</script>

<template>
  <div v-if="!auth.isAuthenticated" class="p-4 max-w-2xl">
    <h1 class="text-xl font-semibold">History</h1>
    <p class="text-sm text-muted-foreground mt-2">Sign in to see the videos you have watched.</p>
    <Button class="mt-4" @click="auth.login()">Sign in</Button>
  </div>

  <div v-else class="p-4">
    <h1 class="text-xl font-semibold mb-4">History</h1>
    <p v-if="error" class="text-destructive mb-4">{{ error }}</p>
    <p v-else-if="!loading && items.length === 0" class="text-sm text-muted-foreground">
      Videos you watch will appear here.
    </p>
    <VideoGrid :videos="items" :loading="loading && items.length === 0" auto-playlist />

    <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
    <div v-else-if="loadingMore" class="flex justify-center p-4">
      <Skeleton class="h-8 w-32" />
    </div>
  </div>
</template>
