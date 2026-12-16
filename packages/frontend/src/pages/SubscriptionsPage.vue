<script setup lang="ts">
import { onMounted, useTemplateRef } from "vue";
import { ListVideo, Video } from "@lucide/vue";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";
import ImportOpmlButton from "@/components/subscription/ImportOpmlButton.vue";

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
      <Empty
        v-else-if="
          !subscriptions.loading &&
          !subscriptions.feedLoading &&
          subscriptions.channels.length === 0
        "
      >
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListVideo />
          </EmptyMedia>
          <EmptyTitle class="text-base">No subscriptions yet</EmptyTitle>
          <EmptyDescription>
            You are not subscribed to any channel yet. Import an OPML file to bring over the
            channels you follow.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <ImportOpmlButton size="lg" class="h-10 w-full" />
        </EmptyContent>
      </Empty>
      <Empty
        v-else-if="
          !subscriptions.loading &&
          !subscriptions.feedLoading &&
          subscriptions.channels.length > 0 &&
          subscriptions.feed.length === 0
        "
      >
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Video />
          </EmptyMedia>
          <EmptyTitle class="text-base">No recent uploads</EmptyTitle>
          <EmptyDescription>
            The channels you follow have not uploaded anything recently.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
      <VideoGrid
        v-if="subscriptions.feed.length || subscriptions.feedLoading"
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
