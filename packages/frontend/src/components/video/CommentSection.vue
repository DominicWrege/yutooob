<script setup lang="ts">
import { ref, watch } from "vue";
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { useYouTube, type CommentSort } from "@/composables/useYouTube";
import { isExpiredCursor } from "@/lib/api";
import type { NormalizedComment } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import CommentItem from "@/components/video/CommentItem.vue";

const props = defineProps<{ videoId: string }>();
const emit = defineEmits<{ seek: [seconds: number] }>();

const { getComments } = useYouTube();

const comments = ref<NormalizedComment[]>([]);
const continuation = ref<string | null>(null);
const total = ref<number | null>(null);
const sort = ref<CommentSort>("top");
const loading = ref(false);
const loadingMore = ref(false);
const error = ref<string | null>(null);
const collapsed = ref(false);

// A sort switch or a new video can land while a request is in flight; only the
// newest one may write its page, otherwise an older response wins the race.
let requestToken = 0;

async function load(): Promise<void> {
  const token = ++requestToken;
  comments.value = [];
  continuation.value = null;
  total.value = null;
  error.value = null;
  loading.value = true;

  try {
    const page = await getComments(props.videoId, { sort: sort.value });
    if (token !== requestToken) return;
    comments.value = page.items;
    continuation.value = page.continuation ?? null;
    total.value = page.estimatedResults ?? null;
  } catch (e: any) {
    if (token === requestToken) error.value = e?.message ?? "Could not load comments";
  } finally {
    if (token === requestToken) loading.value = false;
  }
}

async function loadMore(): Promise<void> {
  if (!continuation.value || loadingMore.value) return;

  const token = requestToken;
  loadingMore.value = true;
  try {
    const page = await getComments(props.videoId, { continuation: continuation.value });
    if (token !== requestToken) return;
    comments.value = [...comments.value, ...page.items];
    continuation.value = page.continuation ?? null;
    total.value = page.estimatedResults ?? total.value;
  } catch (e: any) {
    if (token !== requestToken) return;
    // A stale cursor is not worth reporting: keep the comments already shown
    // and stop paginating, exactly as the grids do.
    if (isExpiredCursor(e)) continuation.value = null;
    else error.value = e?.message ?? "Could not load more comments";
  } finally {
    if (token === requestToken) loadingMore.value = false;
  }
}

function setSort(next: CommentSort): void {
  if (sort.value === next) return;
  sort.value = next;
  load();
}

watch(() => props.videoId, load, { immediate: true });
</script>

<template>
  <section class="mt-8" data-testid="comments">
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <h2 class="text-lg font-semibold">
        Comments
        <span v-if="total" class="text-muted-foreground">· {{ formatCompactNumber(total) }}</span>
      </h2>

      <div class="ml-auto flex items-center gap-1">
        <Button
          :variant="sort === 'top' ? 'secondary' : 'ghost'"
          size="sm"
          :aria-pressed="sort === 'top'"
          @click="setSort('top')"
        >
          Top
        </Button>
        <Button
          :variant="sort === 'new' ? 'secondary' : 'ghost'"
          size="sm"
          :aria-pressed="sort === 'new'"
          @click="setSort('new')"
        >
          Newest
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="gap-1"
          :aria-expanded="!collapsed"
          @click="collapsed = !collapsed"
        >
          <ChevronUp v-if="!collapsed" :size="16" />
          <ChevronDown v-else :size="16" />
          {{ collapsed ? "Show comments" : "Hide comments" }}
        </Button>
      </div>
    </div>

    <div v-if="!collapsed">
      <div v-if="loading" class="space-y-5">
        <div v-for="n in 3" :key="n" class="flex gap-3">
          <Skeleton class="size-8 shrink-0 rounded-full" />
          <div class="flex-1 space-y-2">
            <Skeleton class="h-3 w-40" />
            <Skeleton class="h-3 w-full" />
          </div>
        </div>
      </div>

      <p v-else-if="error" class="text-sm text-destructive">{{ error }}</p>

      <p v-else-if="comments.length === 0" class="text-sm text-muted-foreground">
        No comments to show.
      </p>

      <template v-else>
        <ul class="space-y-5">
          <CommentItem
            v-for="comment in comments"
            :key="comment.id"
            :comment="comment"
            @seek="emit('seek', $event)"
          />
        </ul>

        <Button
          v-if="continuation"
          variant="outline"
          size="sm"
          class="mt-5"
          :disabled="loadingMore"
          @click="loadMore"
        >
          {{ loadingMore ? "Loading…" : "Load more comments" }}
        </Button>
      </template>
    </div>
  </section>
</template>
