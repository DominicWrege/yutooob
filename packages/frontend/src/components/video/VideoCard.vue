<script setup lang="ts">
import type { NormalizedVideo } from "@/types";
import { formatDuration, formatViewCount, formatRelativeDate } from "@/lib/utils";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";

defineProps<{ video: NormalizedVideo }>();

function bestThumbnail(thumbnails: { url: string }[]) {
  return thumbnails[thumbnails.length - 1]?.url ?? "";
}
</script>

<template>
  <RouterLink :to="`/watch?v=${video.id}`" class="group block">
    <div class="relative overflow-hidden rounded-lg">
      <AspectRatio :ratio="16 / 9">
        <img
          :src="bestThumbnail(video.thumbnails)"
          :alt="video.title"
          class="w-full h-full object-cover transition-transform group-hover:scale-105"
          loading="lazy"
        />
      </AspectRatio>
      <Badge variant="secondary" class="absolute bottom-1 right-1 text-xs">
        {{ formatDuration(video.duration) }}
      </Badge>
    </div>

    <div class="mt-2 flex gap-2">
      <div class="flex-1 min-w-0">
        <h3 class="text-sm font-medium leading-snug line-clamp-2">{{ video.title }}</h3>
        <p class="text-xs text-muted-foreground mt-1">{{ video.channel.name }}</p>
        <p class="text-xs text-muted-foreground">
          {{ formatViewCount(video.viewCount) }}
          <span v-if="video.publishedAt"> · {{ formatRelativeDate(video.publishedAt) }}</span>
        </p>
      </div>
    </div>
  </RouterLink>
</template>
