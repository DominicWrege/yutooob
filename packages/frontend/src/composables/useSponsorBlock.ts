import { computed, ref, watch, type Ref } from "vue";
import { api } from "@/lib/api";
import { loadClientConfig } from "@/lib/clientConfig";
import { findSkipTarget, segmentKey } from "@/lib/sponsorBlock";
import type { SponsorSegment } from "@/types";

export interface SponsorBlockOptions {
  /** Skip segments at all; the master switch on the settings page. */
  enabled: Ref<boolean>;
  /** Categories the viewer wants skipped; the rest are fetched but ignored. */
  categories: Ref<string[]>;
}

/**
 * SponsorBlock segments for the video being watched.
 *
 * The backend fetches and caches all supported categories in one response, so
 * changing a category is a client-side filter — no refetch. Only the master
 * switch changes what is requested.
 */
export function useSponsorBlock(
  videoId: Ref<string | null | undefined>,
  options: SponsorBlockOptions,
) {
  const segments = ref<SponsorSegment[]>([]);
  /** Segments the viewer undid; never skipped again for this video. */
  const undone = new Set<string>();

  /** Bumped on every video change, so a slow response cannot overwrite a newer one. */
  let generation = 0;

  /** The fetched segments whose category the viewer still wants skipped. */
  const skippable = computed(() => {
    const allowed = new Set(options.categories.value);
    return segments.value.filter((segment) => allowed.has(segment.category));
  });

  async function load(id: string): Promise<void> {
    const current = ++generation;
    segments.value = [];
    undone.clear();

    // Skipping off means no request at all: the server cache is shared, but a
    // preference the viewer may re-enable later is not worth warming now.
    if (!options.enabled.value) return;

    // A disabled instance answers with an empty list anyway; not asking keeps
    // the request log clean and the player free of a pointless round trip.
    // A config without the flag (an older backend, an intercepted response) is
    // treated as enabled rather than silently off.
    const config = await loadClientConfig();
    if (config.sponsorBlock?.enabled === false) return;
    if (current !== generation) return;

    try {
      const response = await api.getSponsorSegments(id);
      if (current !== generation) return;
      segments.value = [...response.segments].sort((a, b) => a.start - b.start);
    } catch (error) {
      // Skipping is an enhancement: a failed lookup must not disturb playback.
      console.warn("[SponsorBlock] Could not load segments", error);
    }
  }

  watch(
    [videoId, () => options.enabled.value],
    ([id, enabled]) => {
      if (id && enabled) {
        void load(id);
      } else {
        generation += 1;
        segments.value = [];
        undone.clear();
      }
    },
    { immediate: true },
  );

  /** The segment playback has entered, if it should be skipped. */
  function findSkip(time: number): SponsorSegment | null {
    if (!options.enabled.value) return null;
    return findSkipTarget(skippable.value, time, undone);
  }

  /** Stop offering a segment: the viewer chose to watch it. */
  function watchThrough(segment: SponsorSegment): void {
    undone.add(segmentKey(segment));
  }

  return { segments, skippable, findSkip, watchThrough };
}
