<script setup lang="ts">
import { ref, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { SearchX } from "@lucide/vue";
import { useYouTube } from "@/composables/useYouTube";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { isExpiredCursor } from "@/lib/api";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedVideo } from "@/types";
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
const { search } = useYouTube();

const videos = ref<NormalizedVideo[]>([]);
const continuation = ref<string | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const error = ref<string | null>(null);

function currentQuery(): string {
  return (route.query.q as string) || "";
}

useDocumentTitle(currentQuery);

async function doSearch(): Promise<void> {
  const q = currentQuery();
  videos.value = [];
  continuation.value = null;
  error.value = null;
  if (!q) return;

  loading.value = true;
  try {
    const result = await search(q);
    if (currentQuery() !== q) return; // a newer search superseded this one
    videos.value = result.items;
    continuation.value = result.continuation ?? null;
  } catch (e: any) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  const q = currentQuery();
  if (!q || !continuation.value || loadingMore.value) return;

  loadingMore.value = true;
  try {
    const result = await search(q, continuation.value);
    if (currentQuery() !== q) return;
    videos.value = [...videos.value, ...result.items];
    continuation.value = result.continuation ?? null;
  } catch (e: any) {
    if (isExpiredCursor(e)) continuation.value = null;
    else error.value = e.message;
  } finally {
    loadingMore.value = false;
  }
}

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

watch(() => route.query.q, doSearch, { immediate: true });
</script>

<template>
  <div class="p-4">
    <h1 v-if="currentQuery()" class="text-xl font-semibold mb-4">
      Results for "{{ currentQuery() }}"
    </h1>
    <p v-if="error" class="text-destructive">{{ error }}</p>
    <Empty v-else-if="!loading && videos.length === 0">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchX />
        </EmptyMedia>
        <EmptyTitle class="text-base">
          {{ currentQuery() ? "No results found" : "Search for videos" }}
        </EmptyTitle>
        <EmptyDescription>
          {{
            currentQuery()
              ? "Try different keywords or check the spelling."
              : "Use the search box to find videos."
          }}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
    <VideoGrid v-if="videos.length || loading" :videos="videos" :loading="loading" auto-playlist />

    <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
    <div v-else-if="loadingMore" class="flex justify-center p-4">
      <Skeleton class="h-8 w-32" />
    </div>
  </div>
</template>
