import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { api } from "@/lib/api";
import type { NormalizedVideo, Subscription } from "@/types";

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
  const loading = ref(false);
  const feedLoading = ref(false);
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
    try {
      const data = await api.get<{ items: NormalizedVideo[] }>("/subscriptions/feed");
      feed.value = data.items;
    } catch (e: any) {
      error.value = e.message;
    } finally {
      feedLoading.value = false;
    }
  }

  /** Forget the signed-in user's subscriptions (on sign-out). */
  function reset(): void {
    channels.value = [];
    feed.value = [];
    error.value = null;
  }

  return {
    channels,
    feed,
    loading,
    feedLoading,
    error,
    isSubscribed,
    fetchSubscriptions,
    subscribe,
    unsubscribe,
    fetchFeed,
    reset,
  };
});
