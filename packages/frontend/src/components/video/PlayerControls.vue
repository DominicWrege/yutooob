<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Settings,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from "@lucide/vue";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "@/composables/useYoutubePlayer";
import { SETTINGS_LANGUAGES } from "@/lib/settings";

/**
 * The player's own control bar and menus.
 *
 * Native controls are disabled: they cannot show a quality menu, and their
 * speed and caption entries are inconsistent across browsers. This bar keeps
 * the transport, the time and the volume, adds "Auto" and "Speed" shortcuts,
 * and a gear menu with the viewer's playback toggles and the track pickers.
 */
const props = defineProps<{
  paused: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  qualityLevels: QualityLevel[];
  autoQuality: boolean;
  activeQualityId: number | null;
  subtitleTracks: SubtitleTrack[];
  activeSubtitleId: number | null;
  audioTracks: AudioTrack[];
  activeAudioId: number | null;
  playbackRate: number;
  mirror: boolean;
  loop: boolean;
  autoplay: boolean;
  /** Playlist neighbours; both false when the video was opened on its own. */
  hasPrevious: boolean;
  hasNext: boolean;
}>();

const emit = defineEmits<{
  togglePlay: [];
  previous: [];
  next: [];
  seek: [seconds: number];
  seekBy: [delta: number];
  volume: [value: number];
  mute: [muted: boolean];
  quality: [auto: boolean, id?: number];
  subtitle: [id: number | null];
  audio: [id: number];
  speed: [rate: number];
  mirror: [enabled: boolean];
  loop: [enabled: boolean];
  autoplay: [enabled: boolean];
  fullscreen: [];
}>();

/** Playback speeds, in the 0.25 steps the settings page also offers, fastest first. */
const SPEEDS = [2, 1.75, 1.5, 1.25, 1, 0.75, 0.5, 0.25];

type MenuView = "settings" | "more" | "quality" | "subtitles" | "audio" | "speed";

const menu = ref<MenuView | null>(null);
const controlsVisible = ref(true);
const seeking = ref(false);
let hideTimer: number | null = null;

const root = ref<HTMLElement | null>(null);

const activeQuality = computed(
  () => props.qualityLevels.find((level) => level.id === props.activeQualityId) ?? null,
);

const qualityLabel = computed(() => {
  if (props.autoQuality) {
    return activeQuality.value ? `Auto (${activeQuality.value.height}p)` : "Auto";
  }
  return activeQuality.value?.label ?? "Auto";
});

const subtitleLabel = computed(() => {
  if (props.activeSubtitleId === null) return "Off";
  const track = props.subtitleTracks.find((candidate) => candidate.id === props.activeSubtitleId);
  return track?.label ?? "On";
});

const audioLabel = computed(() => {
  const track = props.audioTracks.find((candidate) => candidate.id === props.activeAudioId);
  return track ? audioTrackLabel(track) : "Original";
});

const speedLabel = computed(() =>
  props.playbackRate === 1 ? "Speed" : speedText(props.playbackRate),
);

const playedPercent = computed(() => {
  if (!props.duration || !Number.isFinite(props.duration)) return 0;
  return Math.min(100, (props.currentTime / props.duration) * 100);
});

const bufferedPercent = computed(() => {
  if (!props.duration || !Number.isFinite(props.duration)) return 0;
  return Math.min(100, (props.buffered / props.duration) * 100);
});

/** Human label for an audio track: prefer a language name over a raw tag. */
function audioTrackLabel(track: AudioTrack): string {
  const languageName = SETTINGS_LANGUAGES.find((language) =>
    track.language.toLowerCase().startsWith(language.code),
  )?.label;
  const label = track.label?.trim();

  // Manifests often repeat the tag as the label ("en"); the language name is
  // friendlier. Named tracks ("Stable Volume") keep their name.
  if (!label || label.toLowerCase() === track.language.toLowerCase()) {
    return languageName ?? track.language.toUpperCase() ?? "Audio";
  }
  return label;
}

/** "720p HD"-style label; the suffix is only meaningful for the common ladder. */
function qualityText(level: QualityLevel): string {
  const suffix: Record<number, string> = {
    2160: "4K",
    1440: "QHD",
    1080: "FHD",
    720: "HD",
    480: "SD",
  };
  const name = suffix[level.height];
  return name ? `${level.height}p ${name}` : `${level.height}p`;
}

/** "2.0×", "1.25×": one decimal, a second only when the step needs it. */
function speedText(rate: number): string {
  const fixed = Number.isInteger(rate * 10) ? rate.toFixed(1) : rate.toFixed(2);
  return `${fixed}×`;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
    : `${minutes}:${String(secs).padStart(2, "0")}`;
}

function showControls(): void {
  controlsVisible.value = true;
  if (hideTimer !== null) window.clearTimeout(hideTimer);
  if (!props.paused && menu.value === null) {
    hideTimer = window.setTimeout(() => {
      controlsVisible.value = false;
    }, 3_000);
  }
}

function openMenu(view: MenuView): void {
  menu.value = view;
  showControls();
}

function closeMenu(): void {
  menu.value = null;
  showControls();
}

/** Back goes one level up: a track picker returns to "More", which returns to settings. */
function back(): void {
  menu.value = menu.value === "more" ? "settings" : "more";
}

function chooseQuality(auto: boolean, id?: number): void {
  emit("quality", auto, id);
  closeMenu();
}

function chooseSubtitle(id: number | null): void {
  emit("subtitle", id);
  closeMenu();
}

function chooseAudio(id: number): void {
  emit("audio", id);
  closeMenu();
}

function chooseSpeed(rate: number): void {
  emit("speed", rate);
  closeMenu();
}

function toggleFullscreen(): void {
  emit("fullscreen");
}

function onBackgroundClick(): void {
  emit("togglePlay");
  showControls();
}

/** Seek by dragging the progress track; clicks seek to the pointed position. */
function seekFromPointer(event: PointerEvent): void {
  const track = event.currentTarget as HTMLElement;
  const rect = track.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  emit("seek", ratio * (props.duration || 0));
}

function onSeekDown(event: PointerEvent): void {
  seeking.value = true;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  seekFromPointer(event);
}

function onSeekMove(event: PointerEvent): void {
  if (seeking.value) seekFromPointer(event);
}

function onSeekUp(): void {
  seeking.value = false;
}

function onPointerMove(): void {
  showControls();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape" && menu.value !== null) closeMenu();
}

onMounted(() => {
  document.addEventListener("keydown", onKeydown);
  showControls();
});
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onKeydown);
  if (hideTimer !== null) window.clearTimeout(hideTimer);
});
</script>

<template>
  <div
    ref="root"
    class="absolute inset-0 z-20 flex flex-col justify-end"
    :class="{ 'cursor-none': !controlsVisible }"
    @pointermove="onPointerMove"
    @click="onBackgroundClick"
    @dblclick.stop="toggleFullscreen"
  >
    <!-- Menus open above the bar, anchored bottom-right like the reference. -->
    <div
      v-if="menu"
      class="absolute bottom-16 right-2 w-64 overflow-hidden rounded-lg border border-white/15 bg-neutral-950/95 text-sm text-neutral-100 shadow-xl backdrop-blur"
      role="dialog"
      :aria-label="menu === 'settings' ? 'Player settings' : 'Playback settings'"
      @click.stop
    >
      <!-- Player toggles + entry into the track pickers. -->
      <template v-if="menu === 'settings'">
        <ul class="py-1">
          <li class="flex items-center justify-between gap-3 px-3 py-2">
            <span id="mirror-label">Mirror video</span>
            <button
              type="button"
              role="switch"
              :aria-checked="mirror"
              aria-labelledby="mirror-label"
              class="relative h-5 w-9 shrink-0 rounded-full transition-colors"
              :class="mirror ? 'bg-primary' : 'bg-white/25'"
              @click="emit('mirror', !mirror)"
            >
              <span
                class="absolute top-0.5 size-4 rounded-full bg-white transition-all"
                :class="mirror ? 'left-[18px]' : 'left-0.5'"
              />
            </button>
          </li>
          <li class="flex items-center justify-between gap-3 px-3 py-2">
            <span id="loop-label">Loop video</span>
            <button
              type="button"
              role="switch"
              :aria-checked="loop"
              aria-labelledby="loop-label"
              class="relative h-5 w-9 shrink-0 rounded-full transition-colors"
              :class="loop ? 'bg-primary' : 'bg-white/25'"
              @click="emit('loop', !loop)"
            >
              <span
                class="absolute top-0.5 size-4 rounded-full bg-white transition-all"
                :class="loop ? 'left-[18px]' : 'left-0.5'"
              />
            </button>
          </li>
          <li class="flex items-center justify-between gap-3 px-3 py-2">
            <span id="autoplay-label">Autoplay</span>
            <button
              type="button"
              role="switch"
              :aria-checked="autoplay"
              aria-labelledby="autoplay-label"
              class="relative h-5 w-9 shrink-0 rounded-full transition-colors"
              :class="autoplay ? 'bg-primary' : 'bg-white/25'"
              @click="emit('autoplay', !autoplay)"
            >
              <span
                class="absolute top-0.5 size-4 rounded-full bg-white transition-all"
                :class="autoplay ? 'left-[18px]' : 'left-0.5'"
              />
            </button>
          </li>
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 border-t border-white/10 px-3 py-2 text-left hover:bg-white/10"
              @click="openMenu('more')"
            >
              <span>More playback settings</span>
              <ChevronRight :size="14" class="text-neutral-400" />
            </button>
          </li>
        </ul>
      </template>

      <!-- Track pickers: quality, subtitles, audio, speed. -->
      <template v-else>
        <div class="flex items-center gap-1 border-b border-white/10 px-1 py-1">
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded hover:bg-white/10"
            aria-label="Back"
            @click="back"
          >
            <ChevronLeft :size="16" />
          </button>
          <span class="text-xs font-medium uppercase tracking-wide text-neutral-400">
            {{ menu === "more" ? "Playback settings" : menu }}
          </span>
        </div>

        <ul v-if="menu === 'more'" class="py-1">
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/10"
              @click="openMenu('quality')"
            >
              <span>Quality</span>
              <span class="flex items-center gap-1 text-neutral-400">
                {{ qualityLabel }}
                <ChevronRight :size="14" />
              </span>
            </button>
          </li>
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/10"
              @click="openMenu('subtitles')"
            >
              <span>Subtitles</span>
              <span class="flex items-center gap-1 text-neutral-400">
                {{ subtitleLabel }}
                <ChevronRight :size="14" />
              </span>
            </button>
          </li>
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/10"
              @click="openMenu('audio')"
            >
              <span>Audio</span>
              <span class="flex items-center gap-1 text-neutral-400">
                {{ audioLabel }}
                <ChevronRight :size="14" />
              </span>
            </button>
          </li>
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-white/10"
              @click="openMenu('speed')"
            >
              <span>Speed</span>
              <span class="flex items-center gap-1 text-neutral-400">
                {{ playbackRate }}×
                <ChevronRight :size="14" />
              </span>
            </button>
          </li>
        </ul>

        <ul v-else-if="menu === 'quality'" class="max-h-72 overflow-y-auto py-1">
          <li v-for="level in qualityLevels" :key="level.height">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/10"
              :aria-pressed="!autoQuality && activeQualityId === level.id"
              @click="chooseQuality(false, level.id)"
            >
              <span>{{ qualityText(level) }}</span>
              <Check
                v-if="!autoQuality && activeQualityId === level.id"
                :size="14"
                class="text-primary"
              />
            </button>
          </li>
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 border-t border-white/10 px-3 py-1.5 text-left text-primary hover:bg-white/10"
              :aria-pressed="autoQuality"
              @click="chooseQuality(true)"
            >
              <span>{{ qualityLabel }}</span>
              <Check v-if="autoQuality" :size="14" />
            </button>
          </li>
        </ul>

        <ul v-else-if="menu === 'subtitles'" class="max-h-72 overflow-y-auto py-1">
          <li>
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/10"
              :aria-pressed="activeSubtitleId === null"
              @click="chooseSubtitle(null)"
            >
              <span>Off</span>
              <Check v-if="activeSubtitleId === null" :size="14" class="text-primary" />
            </button>
          </li>
          <li v-for="track in subtitleTracks" :key="track.id">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/10"
              :aria-pressed="activeSubtitleId === track.id"
              @click="chooseSubtitle(track.id)"
            >
              <span>{{ track.label }}</span>
              <Check v-if="activeSubtitleId === track.id" :size="14" class="text-primary" />
            </button>
          </li>
          <li v-if="subtitleTracks.length === 0" class="px-3 py-2 text-neutral-400">
            No subtitles available.
          </li>
        </ul>

        <ul v-else-if="menu === 'audio'" class="max-h-72 overflow-y-auto py-1">
          <li v-for="track in audioTracks" :key="track.id">
            <button
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left hover:bg-white/10"
              :aria-pressed="activeAudioId === track.id"
              @click="chooseAudio(track.id)"
            >
              <span>{{ audioTrackLabel(track) }}</span>
              <Check v-if="activeAudioId === track.id" :size="14" class="text-primary" />
            </button>
          </li>
          <li v-if="audioTracks.length === 0" class="px-3 py-2 text-neutral-400">
            No alternative audio tracks.
          </li>
        </ul>

        <ul v-else class="py-1">
          <li v-for="speed in SPEEDS" :key="speed">
            <button
              type="button"
              class="block w-full px-3 py-1.5 text-left hover:bg-white/10"
              :class="playbackRate === speed ? 'text-primary' : ''"
              :aria-pressed="playbackRate === speed"
              @click="chooseSpeed(speed)"
            >
              {{ speedText(speed) }}
            </button>
          </li>
        </ul>
      </template>
    </div>

    <!-- The bar itself, over a scrim so the white glyphs stay readable. -->
    <div
      class="px-3 pb-2 pt-8 transition-opacity duration-200"
      :class="controlsVisible || menu !== null ? 'opacity-100' : 'opacity-0'"
      style="background: linear-gradient(to top, rgb(0 0 0 / 0.75), rgb(0 0 0 / 0))"
      @click.stop
    >
      <!-- Seek track: buffered behind, played in front, pointer drag to scrub. -->
      <div
        data-testid="player-seek"
        class="group relative -mx-1 h-5 cursor-pointer touch-none select-none"
        @pointerdown="onSeekDown"
        @pointermove="onSeekMove"
        @pointerup="onSeekUp"
        @pointercancel="onSeekUp"
      >
        <div
          class="absolute inset-x-1 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/25 transition-[height] group-hover:h-1.5"
          :class="{ 'h-1.5': seeking }"
        >
          <div
            class="absolute inset-y-0 left-0 bg-white/30"
            :style="{ width: `${bufferedPercent}%` }"
          />
          <div
            class="absolute inset-y-0 left-0 bg-primary"
            :style="{ width: `${playedPercent}%` }"
          />
        </div>
        <div
          class="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary opacity-0 transition-opacity group-hover:opacity-100"
          :class="{ 'opacity-100': seeking }"
          :style="{ left: `calc(${playedPercent}% + 0px)` }"
        />
      </div>

      <div class="flex items-center gap-1 text-white">
        <button
          type="button"
          class="flex size-9 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent"
          aria-label="Previous video"
          :disabled="!hasPrevious"
          @click="emit('previous')"
        >
          <StepBack :size="19" />
        </button>

        <button
          type="button"
          class="flex size-10 items-center justify-center rounded-full hover:bg-white/15"
          :aria-label="paused ? 'Play' : 'Pause'"
          @click="emit('togglePlay')"
        >
          <Play v-if="paused" :size="22" />
          <Pause v-else :size="22" />
        </button>

        <button
          type="button"
          class="flex size-9 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent"
          aria-label="Next video"
          :disabled="!hasNext"
          @click="emit('next')"
        >
          <StepForward :size="19" />
        </button>

        <span class="ml-1 select-none font-mono text-xs tabular-nums text-white/90">
          {{ formatTime(currentTime) }} / {{ formatTime(duration) }}
        </span>

        <span class="flex-1" />

        <button
          type="button"
          class="rounded px-2 py-1 text-xs font-medium hover:bg-white/15"
          :aria-label="`Quality: ${qualityLabel}`"
          @click="openMenu('quality')"
        >
          {{ autoQuality ? "Auto" : (activeQuality?.label ?? "Auto") }}
        </button>

        <button
          type="button"
          class="rounded px-2 py-1 text-xs font-medium hover:bg-white/15"
          :aria-label="`Speed: ${playbackRate}×`"
          @click="openMenu('speed')"
        >
          {{ speedLabel }}
        </button>

        <button
          type="button"
          class="rounded px-2 py-1 text-xs font-medium hover:bg-white/15"
          :class="activeSubtitleId !== null ? 'text-primary' : ''"
          :aria-label="`Subtitles: ${subtitleLabel}`"
          @click="openMenu('subtitles')"
        >
          Subtitles
        </button>

        <div class="group/volume flex items-center">
          <button
            type="button"
            class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            :aria-label="muted ? 'Unmute' : 'Mute'"
            @click="emit('mute', !muted)"
          >
            <VolumeX v-if="muted || volume === 0" :size="19" />
            <Volume2 v-else :size="19" />
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            class="h-1 w-0 cursor-pointer appearance-none rounded-full bg-white/40 opacity-0 transition-all group-hover/volume:w-20 group-hover/volume:opacity-100 focus-visible:w-20 focus-visible:opacity-100"
            :value="muted ? 0 : volume"
            aria-label="Volume"
            @input="emit('volume', Number(($event.target as HTMLInputElement).value))"
          />
        </div>

        <button
          type="button"
          class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
          :aria-label="menu === 'settings' ? 'Close player settings' : 'Player settings'"
          :aria-expanded="menu === 'settings'"
          @click="menu === 'settings' ? closeMenu() : openMenu('settings')"
        >
          <Settings :size="18" />
        </button>
      </div>
    </div>
  </div>
</template>
