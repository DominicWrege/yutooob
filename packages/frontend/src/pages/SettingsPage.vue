<script setup lang="ts">
import { computed, useTemplateRef } from "vue";
import OverlayCloseButton from "@/components/layout/OverlayCloseButton.vue";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useLeaveOnOutsideClick } from "@/composables/useLeaveOnOutsideClick";
import { useToast } from "@/composables/useToast";
import { SEGMENT_CATEGORIES } from "@/lib/sponsorBlock";
import { PLAYBACK_SPEEDS, QUALITY_PREFERENCES, SETTINGS_LANGUAGES } from "@/lib/settings";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";

const settings = useSettingsStore();
const auth = useAuthStore();
const toast = useToast();
const content = useTemplateRef<HTMLElement>("content");

useDocumentTitle("Settings");
useLeaveOnOutsideClick(content);

const sponsorBlock = computed(() => settings.sponsorBlock);
const player = computed(() => settings.player);
const comments = computed(() => settings.comments);

/** Run a preference write, reporting a failure instead of silently reverting. */
async function persist(change: () => Promise<void>): Promise<void> {
  try {
    await change();
  } catch (error: any) {
    toast.show(error?.message ?? "Could not save your settings", "error");
  }
}

function toggleSponsorBlock(enabled: boolean): void {
  void persist(() => settings.setSponsorBlockEnabled(enabled));
}

function toggleCategory(category: string, enabled: boolean): void {
  void persist(() => settings.setCategoryEnabled(category, enabled));
}

function selectValue(event: Event): string {
  return (event.target as HTMLSelectElement).value;
}

function setDefaultQuality(event: Event): void {
  void persist(() => settings.setPlayerDefault("quality", selectValue(event)));
}

function setDefaultSubtitles(event: Event): void {
  void persist(() => settings.setPlayerDefault("subtitles", selectValue(event)));
}

function setDefaultAudio(event: Event): void {
  void persist(() => settings.setPlayerDefault("audio", selectValue(event)));
}

function setDefaultSpeed(event: Event): void {
  const rate = Number(selectValue(event));
  void persist(() => settings.setPlayerDefault("playbackRate", rate));
}

function setPlayerStyle(event: Event): void {
  const style = selectValue(event) === "text-heavy" ? "text-heavy" : "dominik";
  void persist(() => settings.setPlayerDefault("style", style));
}

function setShowRelatedVideos(enabled: boolean): void {
  void persist(() => settings.setPlayerDefault("relatedVideos", enabled));
}

function toggleDanmaku(enabled: boolean): void {
  void persist(() => settings.setDanmakuEnabled(enabled));
}
</script>

<template>
  <div
    class="fixed inset-x-0 top-28 bottom-0 sm:top-16 z-40 overflow-y-auto bg-black/50 p-4 sm:p-6"
    data-testid="settings-backdrop"
  >
    <div class="flex min-h-full items-center justify-center">
      <div
        ref="content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        class="relative w-full max-w-2xl rounded-xl border bg-background p-5 shadow-2xl sm:p-6"
      >
        <OverlayCloseButton />
        <h1 id="settings-title" class="text-2xl font-bold">Settings</h1>
        <p class="mt-1 text-sm text-muted-foreground">
          <template v-if="auth.local"> Saved on this device. </template>
          <template v-else-if="auth.isAuthenticated">
            Saved to your account, so these settings follow you to every device you sign in on.
          </template>
          <template v-else>
            Saved in this browser.
            <button
              type="button"
              class="font-medium text-foreground hover:underline"
              @click="auth.login()"
            >
              Sign in
            </button>
            to keep these settings across devices.
          </template>
        </p>

        <section class="mt-8 rounded-xl border p-5">
          <h2 class="font-semibold">SponsorBlock</h2>
          <p class="mt-1 text-sm text-muted-foreground">
            Skip sponsor reads and other segments from the crowd-sourced
            <a
              href="https://sponsor.ajay.app"
              target="_blank"
              rel="noreferrer noopener"
              class="font-medium hover:underline"
              >SponsorBlock</a
            >
            map. Fetched by this server, never your browser.
          </p>

          <div class="mt-4 flex items-center gap-2">
            <input
              id="sponsorblock-enabled"
              type="checkbox"
              class="size-4 shrink-0 accent-primary"
              :checked="sponsorBlock.enabled"
              aria-label="Skip SponsorBlock segments"
              @change="toggleSponsorBlock(($event.target as HTMLInputElement).checked)"
            />
            <label for="sponsorblock-enabled" class="text-sm font-medium">Skip segments</label>
          </div>

          <fieldset class="mt-5 space-y-4 border-t pt-5" :disabled="!sponsorBlock.enabled">
            <legend class="sr-only">Categories to skip</legend>
            <label
              v-for="category in SEGMENT_CATEGORIES"
              :key="category.id"
              class="flex items-start gap-3"
              :class="{ 'opacity-50': !sponsorBlock.enabled }"
            >
              <input
                type="checkbox"
                class="mt-0.5 size-4 shrink-0 accent-primary"
                :checked="sponsorBlock.categories.includes(category.id)"
                :disabled="!sponsorBlock.enabled"
                @change="toggleCategory(category.id, ($event.target as HTMLInputElement).checked)"
              />
              <span class="min-w-0">
                <span class="block text-sm font-medium">{{ category.label }}</span>
                <span class="block text-sm text-muted-foreground">{{ category.description }}</span>
              </span>
            </label>
          </fieldset>

          <p v-if="!sponsorBlock.enabled" class="mt-4 text-sm text-muted-foreground">
            Segments are not skipped at all while this is off.
          </p>
        </section>

        <section class="mt-6 rounded-xl border p-5">
          <h2 class="font-semibold">Playback</h2>
          <p class="mt-1 text-sm text-muted-foreground">
            Defaults applied when a video starts. The menu inside the player changes only the video
            you are watching.
          </p>

          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label for="player-quality" class="block text-sm font-medium">Default quality</label>
              <p class="mt-0.5 text-sm text-muted-foreground">
                A ceiling for the automatic quality; the video can still drop lower.
              </p>
              <select
                id="player-quality"
                class="mt-2 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                :value="player.quality"
                @change="setDefaultQuality"
              >
                <option value="auto">Auto</option>
                <option
                  v-for="quality in QUALITY_PREFERENCES.slice(1)"
                  :key="quality"
                  :value="quality"
                >
                  {{ quality }}
                </option>
              </select>
            </div>

            <div>
              <label for="player-speed" class="block text-sm font-medium">Default speed</label>
              <p class="mt-0.5 text-sm text-muted-foreground">
                In 0.25 steps; the player menu can change it per video.
              </p>
              <select
                id="player-speed"
                class="mt-2 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                :value="player.playbackRate"
                @change="setDefaultSpeed"
              >
                <option v-for="speed in PLAYBACK_SPEEDS" :key="speed" :value="speed">
                  {{ speed }}×
                </option>
              </select>
            </div>

            <div>
              <label for="player-subtitles" class="block text-sm font-medium"
                >Default subtitles</label
              >
              <p class="mt-0.5 text-sm text-muted-foreground">
                A language is shown when the video has it; otherwise subtitles stay off.
              </p>
              <select
                id="player-subtitles"
                class="mt-2 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                :value="player.subtitles"
                @change="setDefaultSubtitles"
              >
                <option value="off">Off</option>
                <option value="auto">Automatic (the video's own track)</option>
                <option
                  v-for="language in SETTINGS_LANGUAGES"
                  :key="language.code"
                  :value="language.code"
                >
                  {{ language.label }}
                </option>
              </select>
            </div>

            <div>
              <label for="player-audio" class="block text-sm font-medium">Default audio</label>
              <p class="mt-0.5 text-sm text-muted-foreground">
                A language is chosen when the video offers it; otherwise its original audio plays.
              </p>
              <select
                id="player-audio"
                class="mt-2 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                :value="player.audio"
                @change="setDefaultAudio"
              >
                <option value="original">Original audio</option>
                <option
                  v-for="language in SETTINGS_LANGUAGES"
                  :key="language.code"
                  :value="language.code"
                >
                  {{ language.label }}
                </option>
              </select>
            </div>
          </div>

          <div class="mt-5 border-t pt-5">
            <label for="player-style" class="block text-sm font-medium">Player style</label>
            <p class="mt-0.5 text-sm text-muted-foreground">
              Dominik is the default: speed moves into the gear menu, subtitles become an icon, and
              the scroll wheel changes the volume. Text heavy keeps separate Speed and Subtitles
              labels.
            </p>
            <select
              id="player-style"
              class="mt-2 w-full rounded-md border bg-background px-2 py-1.5 text-sm sm:w-1/2"
              :value="player.style"
              @change="setPlayerStyle"
            >
              <option value="dominik">Dominik</option>
              <option value="text-heavy">Text heavy</option>
            </select>
          </div>

          <div class="mt-5 border-t pt-5">
            <div class="flex items-center gap-2">
              <input
                id="player-related-videos"
                type="checkbox"
                class="size-4 shrink-0 accent-primary"
                :checked="player.relatedVideos"
                @change="setShowRelatedVideos(($event.target as HTMLInputElement).checked)"
              />
              <label for="player-related-videos" class="text-sm font-medium">
                Show related videos
              </label>
            </div>
            <p class="mt-1 pl-6 text-sm text-muted-foreground">
              Display the related videos shelf below the player.
            </p>
          </div>
        </section>

        <section class="mt-6 rounded-xl border p-5">
          <h2 class="font-semibold">Comments</h2>
          <p class="mt-1 text-sm text-muted-foreground">
            Show comments that start with a timestamp, such as
            <code class="rounded bg-muted px-1 py-0.5">1:23 text</code>, as scrolling danmaku over
            the video. The comment list then also gets a Timestamped only filter.
          </p>

          <div class="mt-4 flex items-center gap-2">
            <input
              id="comments-danmaku"
              type="checkbox"
              class="size-4 shrink-0 accent-primary"
              :checked="comments.danmaku"
              @change="toggleDanmaku(($event.target as HTMLInputElement).checked)"
            />
            <label for="comments-danmaku" class="text-sm font-medium">
              Show timestamped comments as danmaku
            </label>
          </div>
          <p class="mt-1 pl-6 text-sm text-muted-foreground">
            Off by default. Only comments loaded in the comment list are used.
          </p>
        </section>
      </div>
    </div>
  </div>
</template>
