<script setup lang="ts">
import { computed } from "vue";
import { Heart, MessageSquare, Pin, ThumbsUp } from "@lucide/vue";
import type { NormalizedComment } from "@/types";
import { formatCompactNumber, formatRelativeDate } from "@/lib/utils";
import { parseRichText } from "@/lib/richText";
import { Badge } from "@/components/ui/badge";

const props = defineProps<{ comment: NormalizedComment }>();
const emit = defineEmits<{ seek: [seconds: number] }>();

const avatar = computed(() => props.comment.author.thumbnails[0]?.url ?? null);
const replies = computed(() => props.comment.replyCount ?? 0);
const parts = computed(() => parseRichText(props.comment.content));
</script>

<template>
  <li class="flex gap-3">
    <img
      v-if="avatar"
      :src="avatar"
      alt=""
      class="size-8 shrink-0 rounded-full bg-muted object-cover"
      loading="lazy"
    />
    <div v-else class="size-8 shrink-0 rounded-full bg-muted" />

    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <RouterLink
          v-if="comment.author.id"
          :to="`/channel/${comment.author.id}`"
          class="font-medium hover:text-primary"
        >
          {{ comment.author.name }}
        </RouterLink>
        <span v-else class="font-medium">{{ comment.author.name }}</span>

        <Badge v-if="comment.isPinned" variant="secondary" class="gap-1 px-1.5 py-0">
          <Pin :size="10" /> Pinned
        </Badge>
        <Badge v-if="comment.author.isChannelOwner" variant="secondary" class="px-1.5 py-0">
          Creator
        </Badge>
        <Badge v-if="comment.author.isMember" variant="secondary" class="px-1.5 py-0">
          Member
        </Badge>

        <span v-if="comment.publishedAt" class="text-muted-foreground">
          {{ formatRelativeDate(comment.publishedAt) }}
        </span>
      </div>

      <p class="mt-1 text-sm whitespace-pre-wrap break-words">
        <template v-for="(part, index) in parts" :key="index">
          <a
            v-if="part.kind === 'url'"
            :href="part.href"
            target="_blank"
            rel="noopener noreferrer nofollow"
            class="text-primary hover:underline"
          >
            {{ part.text }}
          </a>
          <button
            v-else-if="part.kind === 'timestamp'"
            type="button"
            class="font-medium text-primary hover:underline"
            @click="emit('seek', part.seconds)"
          >
            {{ part.text }}
          </button>
          <template v-else>{{ part.text }}</template>
        </template>
      </p>

      <div class="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
        <span
          v-if="comment.likeCount"
          class="inline-flex items-center gap-1 leading-none tabular-nums"
        >
          <ThumbsUp :size="12" class="shrink-0" />
          {{ formatCompactNumber(comment.likeCount) }}
        </span>
        <span
          v-if="comment.isHearted"
          class="inline-flex items-center gap-1 leading-none tabular-nums"
          title="Hearted by the channel"
        >
          <Heart :size="12" class="shrink-0" />
          <span class="sr-only">Hearted by the channel</span>
        </span>
        <span v-if="replies" class="inline-flex items-center gap-1 leading-none tabular-nums">
          <MessageSquare :size="12" class="shrink-0" />
          {{ formatCompactNumber(replies) }} {{ replies === 1 ? "reply" : "replies" }}
        </span>
      </div>
    </div>
  </li>
</template>
