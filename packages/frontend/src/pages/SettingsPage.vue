<script setup lang="ts">
import { computed } from "vue";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useToast } from "@/composables/useToast";
import { SEGMENT_CATEGORIES } from "@/lib/sponsorBlock";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";

const settings = useSettingsStore();
const auth = useAuthStore();
const toast = useToast();

useDocumentTitle("Settings");

const sponsorBlock = computed(() => settings.sponsorBlock);

const storageNote = computed(() =>
  auth.isAuthenticated
    ? "Saved to your account, so these settings follow you to every device you sign in on."
    : "Saved in this browser. Sign in to keep these settings across devices.",
);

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
</script>

<template>
  <div class="mx-auto max-w-2xl px-4 py-8">
    <h1 class="text-2xl font-bold">Settings</h1>
    <p class="mt-1 text-sm text-muted-foreground">{{ storageNote }}</p>

    <section class="mt-8 rounded-xl border p-5">
      <h2 class="font-semibold">SponsorBlock</h2>
      <p class="mt-1 text-sm text-muted-foreground">
        Skip sponsor reads, self-promos, intros and other segments the crowd-sourced
        <a
          href="https://sponsor.ajay.app"
          target="_blank"
          rel="noreferrer noopener"
          class="font-medium hover:underline"
          >SponsorBlock</a
        >
        map knows about. The segments come from this instance, which caches them; your browser never
        talks to SponsorBlock.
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

      <p v-if="!auth.isAuthenticated" class="mt-5 border-t pt-4 text-sm text-muted-foreground">
        <button type="button" class="font-medium hover:underline" @click="auth.login()">
          Sign in
        </button>
        to sync these settings to your account.
      </p>
    </section>
  </div>
</template>
