<script setup lang="ts">
import { computed } from "vue";
import { preparePlayback } from "@/streaming/preparePlayback";
import type { NormalizedShort } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import { largestThumbnail } from "@/lib/thumbnail";
import { Badge } from "@/components/ui/badge";

const props = defineProps<{ short: NormalizedShort }>();

/** Shorts only ship vertical frames; the largest available is the best fit. */
const thumbnail = computed(() => {
  return largestThumbnail(props.short.thumbnails);
});
</script>

<template>
  <RouterLink
    :to="`/watch?v=${short.id}`"
    class="group block"
    @pointerenter="preparePlayback"
    @focus="preparePlayback"
  >
    <div class="relative overflow-hidden rounded-lg bg-muted">
      <div class="aspect-[9/16]">
        <img
          :src="thumbnail"
          :alt="short.title"
          class="h-full w-full object-cover transition-transform group-hover:scale-105"
          loading="lazy"
        />
      </div>
      <Badge
        v-if="short.viewCount"
        variant="secondary"
        class="absolute bottom-1.5 left-1.5 text-[10px]"
      >
        {{ formatCompactNumber(short.viewCount) }} views
      </Badge>
    </div>
    <h3 class="mt-2 text-sm font-medium leading-snug line-clamp-2">{{ short.title }}</h3>
  </RouterLink>
</template>
