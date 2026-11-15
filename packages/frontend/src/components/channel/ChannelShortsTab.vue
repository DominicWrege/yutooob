<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { useYouTube } from "@/composables/useYouTube";
import { usePagedList } from "@/composables/usePagedList";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import type { NormalizedShort } from "@/types";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import ShortCard from "@/components/video/ShortCard.vue";

const props = defineProps<{ channelId: string }>();

const { getChannelShorts } = useYouTube();
const { items, continuation, loading, loadingMore, error, load, loadMore } =
  usePagedList<NormalizedShort>((cursor) => getChannelShorts(props.channelId, cursor));

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, loadMore, loadingMore);

onMounted(load);
</script>

<template>
  <p v-if="error" class="px-4 pb-4 text-sm text-destructive">{{ error }}</p>

  <div class="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
    <template v-if="loading">
      <div v-for="i in 10" :key="i" class="space-y-2">
        <Skeleton class="aspect-[9/16] rounded-lg" />
        <Skeleton class="h-3 w-3/4" />
      </div>
    </template>
    <ShortCard v-for="short in items" :key="short.id" :short="short" />
  </div>

  <p
    v-if="!loading && !error && items.length === 0"
    class="px-4 pb-4 text-sm text-muted-foreground"
  >
    No shorts on this channel.
  </p>

  <div v-if="continuation && !loadingMore" ref="sentinel" class="h-1" aria-hidden="true" />
  <div v-else-if="loadingMore" class="flex justify-center p-4">
    <Skeleton class="h-8 w-32" />
  </div>
</template>
