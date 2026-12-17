import { computed, ref, watch } from "vue";
import { defineStore } from "pinia";
import { useLocalStorage } from "@vueuse/core";
import { api } from "@/lib/api";
import {
  canonicalCategories,
  defaultPreferences,
  normalisePreferences,
  SETTINGS_STORAGE_KEY,
  type PlayerDefaults,
  type Preferences,
} from "@/lib/settings";
import { useAuthStore } from "@/stores/auth";

/** Where the current preferences live. */
export type SettingsSource = "local" | "account";

/**
 * Viewer preferences.
 *
 * Anonymous: read and written in `localStorage`. Signed in: read and written
 * through `/api/settings`, so they follow the account. Signing in adopts the
 * account's document, signing out returns to the copy this browser kept — both
 * are the same `load()`.
 */
export const useSettingsStore = defineStore("settings", () => {
  const auth = useAuthStore();

  const preferences = ref<Preferences>(defaultPreferences());
  const loaded = ref(false);
  const saving = ref(false);
  const source = ref<SettingsSource>("local");

  const localPreferences = useLocalStorage<Preferences>(
    SETTINGS_STORAGE_KEY,
    defaultPreferences(),
    {
      flush: "sync",
      writeDefaults: false,
      serializer: {
        read: (raw) => {
          try {
            return normalisePreferences(JSON.parse(raw));
          } catch {
            return defaultPreferences();
          }
        },
        write: (value) => JSON.stringify(value),
      },
    },
  );

  const sponsorBlock = computed(() => preferences.value.sponsorBlock);
  const player = computed(() => preferences.value.player);
  const comments = computed(() => preferences.value.comments);

  async function load(): Promise<void> {
    if (auth.isAuthenticated) {
      try {
        const data = await api.get<{ settings: unknown }>("/settings");
        preferences.value = normalisePreferences(data.settings);
        source.value = "account";
      } catch (error) {
        // A failing account read must not leave the player without settings:
        // fall back to this browser's copy rather than to nothing.
        console.warn("[Settings] Could not load account settings; using this browser's", error);
        preferences.value = localPreferences.value;
        source.value = "local";
      }
    } else {
      preferences.value = localPreferences.value;
      source.value = "local";
    }
    loaded.value = true;
  }

  async function save(next: Preferences): Promise<void> {
    const normalised = normalisePreferences(next);
    const previous = preferences.value;
    // Optimistic: the toggle responds immediately and reverts if the write fails.
    preferences.value = normalised;
    saving.value = true;
    try {
      if (auth.isAuthenticated) {
        await api.put<{ settings: unknown }>("/settings", normalised);
        source.value = "account";
      } else {
        localPreferences.value = normalised;
        source.value = "local";
      }
    } catch (error) {
      preferences.value = previous;
      throw error;
    } finally {
      saving.value = false;
    }
  }

  async function setSponsorBlockEnabled(enabled: boolean): Promise<void> {
    await save({
      ...preferences.value,
      sponsorBlock: { ...preferences.value.sponsorBlock, enabled },
    });
  }

  /** Change one of the playback defaults applied when a video starts. */
  async function setPlayerDefault<K extends keyof PlayerDefaults>(
    key: K,
    value: PlayerDefaults[K],
  ): Promise<void> {
    await save({
      ...preferences.value,
      player: { ...preferences.value.player, [key]: value },
    });
  }

  async function setCategoryEnabled(category: string, enabled: boolean): Promise<void> {
    const chosen = new Set(preferences.value.sponsorBlock.categories);
    if (enabled) chosen.add(category);
    else chosen.delete(category);

    await save({
      ...preferences.value,
      sponsorBlock: {
        ...preferences.value.sponsorBlock,
        categories: canonicalCategories([...chosen]),
      },
    });
  }

  async function setDanmakuEnabled(enabled: boolean): Promise<void> {
    await save({
      ...preferences.value,
      comments: { ...preferences.value.comments, danmaku: enabled },
    });
  }

  // The initial run reads the local copy; the session fetch then flips the
  // auth state and this loads the account's version. Sign-out goes the other way.
  watch(
    () => auth.user,
    () => void load(),
    { immediate: true },
  );

  return {
    preferences,
    sponsorBlock,
    player,
    comments,
    loaded,
    saving,
    source,
    load,
    save,
    setSponsorBlockEnabled,
    setCategoryEnabled,
    setDanmakuEnabled,
    setPlayerDefault,
  };
});
