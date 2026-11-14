<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { useToast } from "@/composables/useToast";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();

const pendingChannel = ref<string | null>(null);
const toast = useToast();

onMounted(async () => {
  if (!auth.loaded) await auth.fetchMe();
  if (!auth.isAuthenticated) return;

  void subscriptions.fetchSubscriptions();
  void subscriptions.fetchFeed();
});

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, () => void subscriptions.loadMoreFeed(), subscriptions.feedLoadingMore);

async function unsubscribe(channelId: string): Promise<void> {
  pendingChannel.value = channelId;
  try {
    await subscriptions.unsubscribe(channelId);
  } catch (e: any) {
    toast.show(e?.message ?? "Could not unsubscribe", "error");
  } finally {
    pendingChannel.value = null;
  }
}
</script>

<template>
  <div v-if="!auth.isAuthenticated" class="p-4 max-w-2xl">
    <h1 class="text-xl font-semibold">Subscriptions</h1>
    <p class="text-sm text-muted-foreground mt-2">
      Sign in to follow channels and see their latest uploads.
    </p>
    <Button class="mt-4" @click="auth.login()">Sign in</Button>
  </div>

  <div v-else class="p-4 space-y-8">
    <section>
      <h1 class="text-xl font-semibold mb-4">Latest</h1>
      <p v-if="subscriptions.error" class="text-destructive mb-4">{{ subscriptions.error }}</p>
      <p
        v-else-if="!subscriptions.feedLoading && subscriptions.channels.length === 0"
        class="text-sm text-muted-foreground"
      >
        You are not subscribed to any channel yet.
      </p>
      <VideoGrid
        :videos="subscriptions.feed"
        :loading="subscriptions.feedLoading && subscriptions.feed.length === 0"
      />

      <div
        v-if="subscriptions.feedContinuation && !subscriptions.feedLoadingMore"
        ref="sentinel"
        class="h-1"
        aria-hidden="true"
      />
      <div v-else-if="subscriptions.feedLoadingMore" class="flex justify-center p-4">
        <Skeleton class="h-8 w-32" />
      </div>
    </section>

    <section v-if="subscriptions.channels.length">
      <h2 class="text-lg font-semibold mb-3">Channels</h2>
      <ul class="divide-y rounded-lg border">
        <li
          v-for="channel in subscriptions.channels"
          :key="channel.channelId"
          class="flex items-center gap-3 p-3"
        >
          <RouterLink
            :to="`/channel/${channel.channelId}`"
            class="flex items-center gap-3 min-w-0 flex-1"
          >
            <img
              v-if="channel.channelThumbnail"
              :src="channel.channelThumbnail"
              alt=""
              class="size-10 rounded-full object-cover bg-muted"
            />
            <span v-else class="size-10 rounded-full bg-muted" />
            <span class="text-sm font-medium truncate">{{ channel.channelName }}</span>
          </RouterLink>
          <Button
            variant="outline"
            size="sm"
            :disabled="pendingChannel === channel.channelId"
            @click="unsubscribe(channel.channelId)"
          >
            Unsubscribe
          </Button>
        </li>
      </ul>
    </section>
  </div>
</template>
