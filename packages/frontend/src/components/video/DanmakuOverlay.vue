<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";
import type { NormalizedComment } from "@/types";
import { extractDanmakuComments, type DanmakuComment } from "@/lib/danmaku";

const props = defineProps<{
  comments: NormalizedComment[];
  currentTime: number;
  duration: number;
  paused: boolean;
}>();

interface ActiveDanmaku extends DanmakuComment {
  key: number;
  top: number;
  durationMs: number;
}

const LANE_COUNT = 6;
const LANE_HEIGHT = 24;
const TOP_INSET = 8;
const PIXELS_PER_SECOND = 120;

const root = useTemplateRef<HTMLElement>("root");
const active = ref<ActiveDanmaku[]>([]);
const danmaku = computed(() => {
  const items = extractDanmakuComments(props.comments);
  return props.duration > 0 ? items.filter((item) => item.seconds <= props.duration) : items;
});

let nextLane = 0;
let nextKey = 0;
let lastTime = -1;

function spawn(comment: DanmakuComment): void {
  const width = root.value?.clientWidth ?? 640;
  const estimatedTextWidth = comment.text.length * 9 + 32;
  const durationMs = Math.min(
    18_000,
    Math.max(6_000, Math.round(((width + estimatedTextWidth) / PIXELS_PER_SECOND) * 1000)),
  );

  active.value.push({
    ...comment,
    key: nextKey++,
    top: TOP_INSET + nextLane * LANE_HEIGHT,
    durationMs,
  });
  nextLane = (nextLane + 1) % LANE_COUNT;
}

function clearActive(): void {
  active.value = [];
  nextLane = 0;
}

function integrate(now: number): void {
  // A seek (backwards or a large forward jump) starts a new playhead position.
  if (now - lastTime < -0.5 || now - lastTime > 1.5) {
    clearActive();
    lastTime = Math.max(-1, now - 0.15);
  }

  for (const comment of danmaku.value) {
    if (comment.seconds > lastTime && comment.seconds <= now + 0.05) spawn(comment);
  }
  lastTime = now;
}

function remove(key: number): void {
  active.value = active.value.filter((item) => item.key !== key);
}

watch(
  () => props.currentTime,
  (now) => integrate(now),
  { immediate: true },
);

watch(danmaku, () => {
  clearActive();
  lastTime = props.currentTime - 0.15;
  integrate(props.currentTime);
});
</script>

<template>
  <div
    ref="root"
    class="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    data-testid="danmaku-overlay"
    aria-hidden="true"
  >
    <span
      v-for="item in active"
      :key="item.key"
      class="danmaku-comment"
      :class="{ 'is-paused': paused }"
      :style="{ top: `${item.top}px`, animationDuration: `${item.durationMs}ms` }"
      data-testid="danmaku-comment"
      @animationend="remove(item.key)"
    >
      {{ item.text }}
    </span>
  </div>
</template>

<style scoped>
.danmaku-comment {
  position: absolute;
  left: 100%;
  white-space: nowrap;
  font-size: 14px;
  line-height: 20px;
  font-weight: 600;
  color: white;
  text-shadow:
    0 1px 2px rgb(0 0 0 / 0.95),
    0 0 4px rgb(0 0 0 / 0.85);
  animation-name: danmaku-scroll;
  animation-timing-function: linear;
  animation-fill-mode: forwards;
  will-change: left, transform;
  user-select: none;
}

.danmaku-comment.is-paused {
  animation-play-state: paused;
}

@keyframes danmaku-scroll {
  from {
    left: 100%;
    transform: translateX(0);
  }

  to {
    left: 0;
    transform: translateX(-100%);
  }
}
</style>
