import { ref, watch, type Ref } from "vue";
import { api } from "@/lib/api";
import { loadClientConfig } from "@/lib/clientConfig";
import { findSkipTarget, segmentKey } from "@/lib/sponsorBlock";
import type { SponsorSegment } from "@/types";

/**
 * SponsorBlock segments for the video being watched.
 *
 * The backend does the fetching and caching; this composable only asks once per
 * video, remembers which segments the viewer chose to watch, and answers "has
 * playback entered a segment?" for the player's progress handler.
 */
export function useSponsorBlock(videoId: Ref<string | null | undefined>) {
  const segments = ref<SponsorSegment[]>([]);
  /** Segments the viewer undid; never skipped again for this video. */
  const undone = new Set<string>();

  /** Bumped on every video change, so a slow response cannot overwrite a newer one. */
  let generation = 0;

  async function load(id: string): Promise<void> {
    const current = ++generation;
    segments.value = [];
    undone.clear();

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
    videoId,
    (id) => {
      if (id) {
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
    return findSkipTarget(segments.value, time, undone);
  }

  /** Stop offering a segment: the viewer chose to watch it. */
  function watchThrough(segment: SponsorSegment): void {
    undone.add(segmentKey(segment));
  }

  return { segments, findSkip, watchThrough };
}
