import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { api, isExpiredCursor } from "@/lib/api";
import type { NormalizedVideo, Subscription } from "@/types";

interface FeedPage {
  items: NormalizedVideo[];
  continuation?: string | null;
}

/** Summary of an OPML import, as reported by the backend. */
export interface OpmlImportResult {
  imported: number;
  skipped: number;
  invalid: number;
  total: number;
}

/** The minimum a channel needs to be subscribable. */
export interface SubscribeTarget {
  id: string;
  name: string;
  thumbnails: { url: string }[];
}

/**
 * Subscriptions live in the backend; this store keeps the list and the merged
 * feed for the current session.
 */
export const useSubscriptionsStore = defineStore("subscriptions", () => {
  const channels = ref<Subscription[]>([]);
  const feed = ref<NormalizedVideo[]>([]);
  const feedContinuation = ref<string | null>(null);
  const loading = ref(false);
  const feedLoading = ref(false);
  const feedLoadingMore = ref(false);
  const error = ref<string | null>(null);

  const channelIds = computed(() => new Set(channels.value.map((channel) => channel.channelId)));

  function isSubscribed(channelId: string): boolean {
    return channelIds.value.has(channelId);
  }

  async function fetchSubscriptions(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      const data = await api.get<{ channels: Subscription[] }>("/subscriptions");
      channels.value = data.channels;
    } catch (e: any) {
      error.value = e.message;
    } finally {
      loading.value = false;
    }
  }

  async function subscribe(target: SubscribeTarget): Promise<Subscription> {
    const created = await api.post<Subscription>("/subscriptions", {
      channelId: target.id,
      channelName: target.name,
      channelThumbnail: target.thumbnails[0]?.url ?? null,
    });

    if (!channels.value.some((channel) => channel.channelId === created.channelId)) {
      channels.value = [created, ...channels.value];
    }
    return created;
  }

  async function unsubscribe(channelId: string): Promise<void> {
    await api.delete(`/subscriptions/${encodeURIComponent(channelId)}`);
    channels.value = channels.value.filter((channel) => channel.channelId !== channelId);
    // Drop that channel's uploads from the cached feed too.
    feed.value = feed.value.filter((video) => video.channel.id !== channelId);
  }

  async function fetchFeed(): Promise<void> {
    feedLoading.value = true;
    error.value = null;
    feed.value = [];
    feedContinuation.value = null;
    try {
      const data = await api.get<FeedPage>("/subscriptions/feed");
      feed.value = data.items;
      feedContinuation.value = data.continuation ?? null;
    } catch (e: any) {
      error.value = e.message;
    } finally {
      feedLoading.value = false;
    }
  }

  async function loadMoreFeed(): Promise<void> {
    if (!feedContinuation.value || feedLoadingMore.value) return;

    feedLoadingMore.value = true;
    try {
      const cursor = encodeURIComponent(feedContinuation.value);
      const data = await api.get<FeedPage>(`/subscriptions/feed?continuation=${cursor}`);
      const seen = new Set(feed.value.map((video) => video.id));
      feed.value = [...feed.value, ...data.items.filter((video) => !seen.has(video.id))];
      feedContinuation.value = data.continuation ?? null;
    } catch (e: any) {
      // A stale cursor just ends the feed; anything else is worth showing.
      if (isExpiredCursor(e)) feedContinuation.value = null;
      else error.value = e.message;
    } finally {
      feedLoadingMore.value = false;
    }
  }

  /** Upload an OPML document and refresh the lists it changed. */
  async function importOpml(document: string): Promise<OpmlImportResult> {
    const result = await api.postText<OpmlImportResult>(
      "/subscriptions/opml",
      document,
      "text/x-opml",
    );

    await fetchSubscriptions();
    void fetchFeed();
    return result;
  }

  /** Download the subscription list as an OPML document. */
  function exportOpml(): Promise<Blob> {
    return api.getBlob("/subscriptions/opml");
  }

  /** Forget the signed-in user's subscriptions (on sign-out). */
  function reset(): void {
    channels.value = [];
    feed.value = [];
    feedContinuation.value = null;
    error.value = null;
  }

  return {
    channels,
    feed,
    feedContinuation,
    loading,
    feedLoading,
    feedLoadingMore,
    error,
    isSubscribed,
    fetchSubscriptions,
    subscribe,
    unsubscribe,
    fetchFeed,
    loadMoreFeed,
    importOpml,
    exportOpml,
    reset,
  };
});
