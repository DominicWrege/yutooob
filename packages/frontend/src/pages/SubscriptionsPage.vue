<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();

useDocumentTitle("Subscriptions");

onMounted(async () => {
  if (!auth.loaded) await auth.fetchMe();
  if (!auth.isAuthenticated) return;

  void subscriptions.fetchSubscriptions();
  void subscriptions.fetchFeed();
});

const sentinel = useTemplateRef<HTMLElement>("sentinel");
useInfiniteScroll(sentinel, () => void subscriptions.loadMoreFeed(), subscriptions.feedLoadingMore);
</script>

<template>
  <div v-if="!auth.isAuthenticated" class="p-4 max-w-2xl">
    <h1 class="text-xl font-semibold">Subscriptions</h1>
    <p class="text-sm text-muted-foreground mt-2">
      Sign in to follow channels and see their latest uploads.
    </p>
    <Button class="mt-4" @click="auth.login()">Sign in</Button>
  </div>

  <div v-else class="p-4">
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
        auto-playlist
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
  </div>
</template>
