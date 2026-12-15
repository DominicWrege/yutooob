<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import {
  Captions,
  Check,
  Maximize,
  Minimize,
  Pause,
  Play,
  RectangleHorizontal,
  Settings,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from "@lucide/vue";
import type { AudioTrack, QualityLevel, SubtitleTrack } from "@/composables/useYoutubePlayer";
import { SETTINGS_LANGUAGES, type PlayerStyle } from "@/lib/settings";

/**
 * The player's own control bar and menus.
 *
 * Native controls are disabled: they cannot show a quality menu, and their
 * speed and caption entries are inconsistent across browsers. This bar keeps
 * the transport, the time and the volume, and adds the shortcuts and the gear.
 *
 * Menus have no back button: each one opens centred above the button it belongs
 * to (Auto → quality, Speed → speed, Subtitles → subtitles, speaker → volume,
 * gear → settings), so where it came from is visible, and a click anywhere else
 * dismisses it. The "dominik" style instead puts speed in the gear menu, shows
 * subtitles as an icon and lets the scroll wheel change the volume.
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
  /** Playlist neighbours; the matching button is absent when one is missing. */
  hasPrevious: boolean;
  hasNext: boolean;
  /**
   * Docked mini-player: the bar is a fraction of its usual width, so the
   * quality/speed/subtitle shortcuts stand down and the transport stays usable.
   */
  compact?: boolean;
  /** Wide layout (the whole page width) rather than the standard column. */
  theater?: boolean;
  /** Control layout; see the component comment. */
  variant?: PlayerStyle;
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
  theater: [];
}>();

/** Playback speeds, in the 0.25 steps the settings page also offers, fastest first. */
const SPEEDS = [2, 1.75, 1.5, 1.25, 1, 0.75, 0.5, 0.25];

type MenuView = "settings" | "quality" | "subtitles" | "speed" | "volume";

const dominik = computed(() => props.variant === "dominik");

const menu = ref<MenuView | null>(null);
/** Button that opened the menu; clicks on it toggle rather than dismiss. */
const menuTrigger = ref<HTMLElement | null>(null);
/** Panel position inside the bar: centred on its button, above the seek track. */
const menuLeft = ref(0);
const menuBottom = ref(0);

/**
 * Hover hints for the buttons that have a keyboard shortcut. They float in the
 * same place and style as the menus, so the bar has one visual language.
 */
const hint = ref<{ kind: "play" | "previous" | "next"; target: HTMLElement } | null>(null);
const hintLeft = ref(0);
const hintBottom = ref(0);
const hintBox = ref<HTMLElement | null>(null);
const controlsVisible = ref(true);
const seeking = ref(false);
const isFullscreen = ref(false);
let hideTimer: number | null = null;

const root = ref<HTMLElement | null>(null);
const bar = ref<HTMLElement | null>(null);
const seekTrack = ref<HTMLElement | null>(null);
/** The visible progress line, not its touch target. */
const progressLine = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);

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

const volumePercent = computed(() => Math.round((props.muted ? 0 : props.volume) * 100));

/** Each menu is only as wide as its entries need to be. */
const panelWidth = computed(() => {
  switch (menu.value) {
    case "settings":
      return "w-64";
    case "speed":
      return "w-max min-w-28";
    case "subtitles":
      return "w-max min-w-44";
    case "quality":
      return "w-max min-w-36";
    case "volume":
      return "w-16";
    default:
      return "w-max";
  }
});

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
      // A hint belongs to a button that just faded away.
      hint.value = null;
    }, 3_000);
  }
}

/**
 * Where a floating box goes: centred on the given button, clamped so a button
 * near the right edge cannot push it off-screen, and flush with the top of the
 * progress line so the playtime below it stays visible.
 */
function anchorFor(trigger: HTMLElement, width: number): { left: number; bottom: number } | null {
  const barElement = bar.value;
  if (!barElement) return null;

  const barRect = barElement.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const center = triggerRect.left - barRect.left + triggerRect.width / 2;
  const maxLeft = Math.max(8, barRect.width - width - 8);
  const left = Math.round(Math.min(Math.max(center - width / 2, 8), maxLeft));

  const lineRect = progressLine.value?.getBoundingClientRect();
  const trackRect = seekTrack.value?.getBoundingClientRect();
  const lineTop = lineRect?.top ?? (trackRect ? trackRect.top + 8 : barRect.bottom - 48);

  return { left, bottom: barRect.bottom - lineTop };
}

function positionMenu(trigger: HTMLElement | null): void {
  if (!trigger) return;
  const anchor = anchorFor(trigger, panel.value?.offsetWidth ?? 256);
  if (!anchor) return;
  menuLeft.value = anchor.left;
  menuBottom.value = anchor.bottom;
}

/** Label follows the player state, so it stays right while hovering Play. */
const hintLabel = computed(() => {
  switch (hint.value?.kind) {
    case "play":
      return props.paused ? "Play (Space)" : "Pause (Space)";
    case "next":
      return "Next (])";
    case "previous":
      return "Previous ([)";
    default:
      return "";
  }
});

function showHint(event: Event, kind: "play" | "previous" | "next"): void {
  if (menu.value !== null) return;
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return;

  hint.value = { kind, target };
  showControls();
  void nextTick(() => {
    const box = hintBox.value;
    const current = hint.value;
    if (!box || !current) return;
    const anchor = anchorFor(current.target, box.offsetWidth);
    if (!anchor) return;
    hintLeft.value = anchor.left;
    hintBottom.value = anchor.bottom;
  });
}

function hideHint(): void {
  hint.value = null;
}

/** Open a panel on its button, or close it when that button is clicked again. */
function toggleMenu(view: MenuView, trigger: EventTarget | null): void {
  if (menu.value === view) {
    closeMenu();
    return;
  }

  menu.value = view;
  menuTrigger.value = trigger instanceof HTMLElement ? trigger : null;
  hint.value = null;
  showControls();
  void nextTick(() => positionMenu(trigger instanceof HTMLElement ? trigger : null));
}

function closeMenu(): void {
  menu.value = null;
  menuTrigger.value = null;
  showControls();
}

/**
 * Any click outside the open panel dismisses it. The bar stops its own clicks
 * from bubbling, so listen in the capture phase on the document; clicks on the
 * opening button are left to its own toggle handler.
 */
function onDocumentClick(event: MouseEvent): void {
  if (menu.value === null) return;
  const target = event.target;
  if (!(target instanceof Node)) return;
  if (panel.value?.contains(target) || menuTrigger.value?.contains(target)) return;
  closeMenu();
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

function onVolumeWheel(event: WheelEvent, openPanel: boolean): void {
  if (!dominik.value || event.deltaY === 0) return;
  event.preventDefault();
  const current = props.muted ? 0 : props.volume;
  const step = event.deltaY < 0 ? 0.05 : -0.05;
  emit("volume", Math.min(1, Math.max(0, current + step)));

  if (openPanel && menu.value !== "volume" && event.currentTarget instanceof HTMLElement) {
    toggleMenu("volume", event.currentTarget);
  } else {
    showControls();
  }
}

function toggleFullscreen(): void {
  emit("fullscreen");
}

function syncFullscreen(): void {
  isFullscreen.value = document.fullscreenElement !== null;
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

/** A panel anchored to a button would drift if the player is resized. */
function onResize(): void {
  closeMenu();
}

onMounted(() => {
  syncFullscreen();
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocumentClick, true);
  window.addEventListener("resize", onResize);
  showControls();
});
onBeforeUnmount(() => {
  document.removeEventListener("fullscreenchange", syncFullscreen);
  document.removeEventListener("keydown", onKeydown);
  document.removeEventListener("click", onDocumentClick, true);
  window.removeEventListener("resize", onResize);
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
    <!-- The bar itself, over a scrim so the white glyphs stay readable. -->
    <div
      ref="bar"
      class="relative px-3 pb-2 pt-8 transition-opacity duration-200"
      :class="controlsVisible || menu !== null ? 'opacity-100' : 'opacity-0'"
      style="background: linear-gradient(to top, rgb(0 0 0 / 0.75), rgb(0 0 0 / 0))"
      @click.stop
    >
      <!-- Hover hint for the shortcut buttons; same look and anchor as the
           menus so the bar reads as one system. -->
      <div
        v-if="hint && menu === null"
        ref="hintBox"
        data-testid="player-hint"
        class="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/15 bg-neutral-950/95 px-2 py-1 text-xs text-neutral-100 shadow-lg backdrop-blur"
        :style="{ left: `${hintLeft}px`, bottom: `${hintBottom}px` }"
      >
        {{ hintLabel }}
      </div>

      <!-- Panel, centred on the button that opened it. No header or back
           button: which button it belongs to is the position itself. -->
      <div
        v-if="menu"
        ref="panel"
        class="absolute overflow-hidden rounded-lg border border-white/15 bg-neutral-950/95 text-sm text-neutral-100 shadow-xl backdrop-blur"
        :class="panelWidth"
        :style="{ left: `${menuLeft}px`, bottom: `${menuBottom}px` }"
        role="dialog"
        :aria-label="menu === 'settings' ? 'Player settings' : 'Playback settings'"
      >
        <!-- Gear: the sticky playback toggles, then the audio tracks. -->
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
          </ul>
          <div v-if="dominik" class="border-t border-white/10 pt-1">
            <p class="px-3 pt-1 text-xs font-medium uppercase tracking-wide text-neutral-400">
              Speed
            </p>
            <ul class="grid grid-cols-4 gap-1 p-2">
              <li v-for="speed in SPEEDS" :key="speed">
                <button
                  type="button"
                  class="w-full rounded-md px-1.5 py-1 text-center text-xs tabular-nums transition-colors"
                  :class="
                    playbackRate === speed
                      ? 'bg-primary/20 text-primary'
                      : 'text-neutral-200 hover:bg-white/10'
                  "
                  :aria-pressed="playbackRate === speed"
                  @click="chooseSpeed(speed)"
                >
                  {{ speedText(speed) }}
                </button>
              </li>
            </ul>
          </div>
          <div class="border-t border-white/10 pt-1">
            <p class="px-3 pt-1 text-xs font-medium uppercase tracking-wide text-neutral-400">
              Audio
            </p>
            <ul class="py-1">
              <li v-for="track in audioTracks" :key="track.id">
                <button
                  type="button"
                  class="flex w-full items-center justify-between gap-2 whitespace-nowrap px-3 py-1.5 text-left hover:bg-white/10"
                  :aria-pressed="activeAudioId === track.id"
                  @click="chooseAudio(track.id)"
                >
                  <span>{{ audioTrackLabel(track) }}</span>
                  <Check v-if="activeAudioId === track.id" :size="14" class="text-primary" />
                </button>
              </li>
            </ul>
          </div>
        </template>

        <!-- Quality -->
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

        <!-- Subtitles -->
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

        <!-- Volume: a vertical fader, anchored like every other panel. -->
        <div
          v-else-if="menu === 'volume'"
          class="flex flex-col items-center gap-1 px-2 py-2"
          data-testid="volume-panel"
          @wheel="onVolumeWheel($event, false)"
        >
          <span class="text-[11px] tabular-nums text-neutral-300">{{ volumePercent }}%</span>
          <div class="relative h-24 w-5">
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              class="absolute top-1/2 left-1/2 h-5 w-24 -translate-x-1/2 -translate-y-1/2 -rotate-90 cursor-pointer appearance-none bg-transparent [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-white/35 [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-white/35 [&::-webkit-slider-thumb]:mt-[-4px] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
              :value="muted ? 0 : volume"
              aria-label="Volume"
              @input="emit('volume', Number(($event.target as HTMLInputElement).value))"
            />
          </div>
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded-full hover:bg-white/15"
            :aria-label="muted ? 'Unmute' : 'Mute'"
            @click="emit('mute', !muted)"
          >
            <VolumeX v-if="muted || volume === 0" :size="16" />
            <Volume2 v-else :size="16" />
          </button>
        </div>

        <!-- Speed -->
        <ul v-else class="py-1">
          <li v-for="speed in SPEEDS" :key="speed">
            <button
              type="button"
              class="block w-full whitespace-nowrap px-3 py-1.5 text-left hover:bg-white/10"
              :class="playbackRate === speed ? 'text-primary' : ''"
              :aria-pressed="playbackRate === speed"
              @click="chooseSpeed(speed)"
            >
              {{ speedText(speed) }}
            </button>
          </li>
        </ul>
      </div>

      <!-- Seek track: buffered behind, played in front, pointer drag to scrub. -->
      <div
        ref="seekTrack"
        data-testid="player-seek"
        class="group relative -mx-1 h-5 cursor-pointer touch-none select-none"
        @pointerdown="onSeekDown"
        @pointermove="onSeekMove"
        @pointerup="onSeekUp"
        @pointercancel="onSeekUp"
      >
        <div
          ref="progressLine"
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

      <div class="flex flex-wrap items-center gap-1 gap-y-1 text-white">
        <!-- The step buttons exist only where stepping is possible: no playlist,
             or a first/last entry, leaves them out rather than greying them. -->
        <button
          v-if="hasPrevious"
          type="button"
          class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
          aria-label="Previous video"
          @click="emit('previous')"
          @mouseenter="showHint($event, 'previous')"
          @mouseleave="hideHint"
          @focus="showHint($event, 'previous')"
          @blur="hideHint"
        >
          <StepBack :size="19" />
        </button>

        <button
          type="button"
          class="flex size-10 items-center justify-center rounded-full hover:bg-white/15"
          :aria-label="paused ? 'Play' : 'Pause'"
          @click="emit('togglePlay')"
          @mouseenter="showHint($event, 'play')"
          @mouseleave="hideHint"
          @focus="showHint($event, 'play')"
          @blur="hideHint"
        >
          <Play v-if="paused" :size="22" />
          <Pause v-else :size="22" />
        </button>

        <button
          v-if="hasNext"
          type="button"
          class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
          aria-label="Next video"
          @click="emit('next')"
          @mouseenter="showHint($event, 'next')"
          @mouseleave="hideHint"
          @focus="showHint($event, 'next')"
          @blur="hideHint"
        >
          <StepForward :size="19" />
        </button>

        <span class="ml-1 select-none font-mono text-xs tabular-nums text-white/90">
          {{ formatTime(currentTime) }} / {{ formatTime(duration) }}
        </span>

        <span class="flex-1" />

        <!-- The right cluster is spaced a little wider than the transport: each
             button opens its own menu, and a roomier row keeps them from
             reading as one control. -->
        <div class="ml-auto flex items-center gap-2">
          <button
            v-if="!compact"
            type="button"
            class="rounded px-3 py-1 text-sm font-medium hover:bg-white/15"
            :aria-label="`Quality: ${qualityLabel}`"
            @click="toggleMenu('quality', $event.currentTarget)"
          >
            {{ autoQuality ? "Auto" : (activeQuality?.label ?? "Auto") }}
          </button>

          <template v-if="!compact && !dominik">
            <button
              type="button"
              class="rounded px-3 py-1 text-sm font-medium hover:bg-white/15"
              :aria-label="`Speed: ${playbackRate}×`"
              @click="toggleMenu('speed', $event.currentTarget)"
            >
              {{ speedLabel }}
            </button>

            <button
              type="button"
              class="rounded px-3 py-1 text-sm font-medium hover:bg-white/15"
              :class="activeSubtitleId !== null ? 'text-primary' : ''"
              :aria-label="`Subtitles: ${subtitleLabel}`"
              @click="toggleMenu('subtitles', $event.currentTarget)"
            >
              Subtitles
            </button>
          </template>

          <button
            v-else-if="!compact"
            type="button"
            class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            :class="activeSubtitleId !== null ? 'text-primary' : ''"
            :aria-label="`Subtitles: ${subtitleLabel}`"
            :aria-expanded="menu === 'subtitles'"
            @click="toggleMenu('subtitles', $event.currentTarget)"
          >
            <Captions :size="19" />
          </button>

          <button
            type="button"
            class="ml-1 flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            aria-label="Volume"
            :aria-expanded="menu === 'volume'"
            @click="toggleMenu('volume', $event.currentTarget)"
            @wheel="onVolumeWheel($event, true)"
          >
            <VolumeX v-if="muted || volume === 0" :size="19" />
            <Volume2 v-else :size="19" />
          </button>

          <button
            type="button"
            class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            :aria-label="menu === 'settings' ? 'Close player settings' : 'Player settings'"
            :aria-expanded="menu === 'settings'"
            @click="toggleMenu('settings', $event.currentTarget)"
          >
            <Settings :size="18" />
          </button>

          <button
            v-if="!compact"
            type="button"
            class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            :class="theater ? 'text-primary' : ''"
            :aria-label="theater ? 'Exit theater mode' : 'Theater mode'"
            :aria-pressed="theater"
            @click="emit('theater')"
          >
            <RectangleHorizontal :size="18" />
          </button>

          <button
            type="button"
            class="flex size-9 items-center justify-center rounded-full hover:bg-white/15"
            :aria-label="isFullscreen ? 'Exit fullscreen' : 'Fullscreen'"
            :aria-pressed="isFullscreen"
            @click="emit('fullscreen')"
          >
            <Minimize v-if="isFullscreen" :size="18" />
            <Maximize v-else :size="18" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
