<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { ChevronDown, ChevronUp, MessageSquare } from "@lucide/vue";
import { useYouTube, type CommentSort } from "@/composables/useYouTube";
import { isExpiredCursor } from "@/lib/api";
import { parseTimestampedComment } from "@/lib/danmaku";
import type { NormalizedComment } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settings";
import { Button } from "@/components/ui/button";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import CommentItem from "@/components/video/CommentItem.vue";

const props = defineProps<{ videoId: string }>();
const emit = defineEmits<{
  seek: [seconds: number];
  comments: [payload: { items: NormalizedComment[]; sort: CommentSort }];
}>();

const { getComments } = useYouTube();
const settings = useSettingsStore();

const comments = ref<NormalizedComment[]>([]);
const continuation = ref<string | null>(null);
const total = ref<number | null>(null);
const sort = ref<CommentSort>("top");
const loading = ref(false);
const loadingMore = ref(false);
const error = ref<string | null>(null);
const collapsed = ref(false);
const timestampedOnly = ref(false);
const section = useTemplateRef<HTMLElement>("section");
const thread = useTemplateRef<HTMLElement>("thread");

const danmakuEnabled = computed(() => settings.comments.danmaku);
const filteringTimestamped = computed(() => danmakuEnabled.value && timestampedOnly.value);
const timestampedIds = computed(
  () =>
    new Set(
      comments.value
        .filter((comment) => parseTimestampedComment(comment.content) !== null)
        .map((comment) => comment.id),
    ),
);
const visibleComments = computed(() =>
  filteringTimestamped.value
    ? comments.value.filter((comment) => timestampedIds.value.has(comment.id))
    : comments.value,
);

/** Drops the space a hidden thread leaves behind; see `toggleCollapsed`. */
let releaseSpace: (() => void) | null = null;

/**
 * Hiding a long thread at the end of the page would make the browser jump to
 * the new, much shorter end. The section keeps its height instead, so nothing
 * moves, and gives the space up once the viewer has scrolled above it.
 */
function toggleCollapsed(): void {
  releaseSpace?.();
  const element = section.value;
  if (collapsed.value || !element) {
    collapsed.value = !collapsed.value;
    return;
  }

  const shrink = thread.value?.offsetHeight ?? 0;
  element.style.minHeight = `${element.offsetHeight}px`;
  collapsed.value = true;

  const onScroll = () => {
    const root = document.documentElement;
    if (window.scrollY + window.innerHeight <= root.scrollHeight - shrink) releaseSpace?.();
  };
  releaseSpace = () => {
    window.removeEventListener("scroll", onScroll);
    element.style.minHeight = "";
    releaseSpace = null;
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

onBeforeUnmount(() => releaseSpace?.());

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
watch(comments, (items) => emit("comments", { items, sort: sort.value }), { immediate: true });
</script>

<template>
  <section ref="section" class="mt-8" data-testid="comments">
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <h2 class="text-lg font-semibold">
        Comments
        <span v-if="total" class="text-muted-foreground">· {{ formatCompactNumber(total) }}</span>
      </h2>

      <div class="ml-auto flex items-center gap-1">
        <Button
          v-if="danmakuEnabled"
          :variant="filteringTimestamped ? 'secondary' : 'ghost'"
          size="sm"
          :aria-pressed="filteringTimestamped"
          @click="timestampedOnly = !timestampedOnly"
        >
          Timestamped only
        </Button>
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
          @click="toggleCollapsed"
        >
          <ChevronUp v-if="!collapsed" :size="16" />
          <ChevronDown v-else :size="16" />
          <!-- Both labels share one grid cell, so the button keeps its width. -->
          <span class="grid">
            <span class="col-start-1 row-start-1" :class="{ invisible: !collapsed }">
              Show comments
            </span>
            <span class="col-start-1 row-start-1" :class="{ invisible: collapsed }">
              Hide comments
            </span>
          </span>
        </Button>
      </div>
    </div>

    <div v-if="!collapsed" ref="thread">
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

      <Empty v-else-if="visibleComments.length === 0" class="border-0 p-4">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageSquare />
          </EmptyMedia>
          <EmptyTitle>
            {{ filteringTimestamped ? "No timestamped comments to show" : "No comments to show" }}
          </EmptyTitle>
        </EmptyHeader>
      </Empty>

      <template v-else>
        <ul class="space-y-5">
          <CommentItem
            v-for="comment in visibleComments"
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
