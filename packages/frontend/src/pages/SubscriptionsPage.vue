<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from "vue";
import { useAuthStore } from "@/stores/auth";
import { type OpmlImportResult, useSubscriptionsStore } from "@/stores/subscriptions";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useInfiniteScroll } from "@/composables/useInfiniteScroll";
import { useToast } from "@/composables/useToast";
import { Button } from "@/components/ui/button";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";
import VideoGrid from "@/components/video/VideoGrid.vue";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();

useDocumentTitle("Subscriptions");

const pendingChannel = ref<string | null>(null);
const importing = ref(false);
const exporting = ref(false);
const importInput = useTemplateRef<HTMLInputElement>("importInput");
const toast = useToast();

/** Matches the backend's limit, so an oversized file fails before uploading. */
const MAX_OPML_BYTES = 1024 * 1024;

function importSummary(result: OpmlImportResult): string {
  const parts = [
    result.imported
      ? `Imported ${result.imported} channel${result.imported === 1 ? "" : "s"}`
      : "No new channels",
  ];
  if (result.skipped) parts.push(`${result.skipped} already subscribed`);
  if (result.invalid) parts.push(`${result.invalid} not a YouTube channel`);
  return parts.join(", ");
}

async function importOpml(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // Clearing the value lets the same file be picked again after a fix.
  input.value = "";
  if (!file) return;

  if (file.size > MAX_OPML_BYTES) {
    toast.show("OPML file is too large (max 1 MB)", "error");
    return;
  }

  importing.value = true;
  try {
    toast.show(importSummary(await subscriptions.importOpml(await file.text())));
  } catch (e: any) {
    toast.show(e?.message ?? "Could not import the OPML file", "error");
  } finally {
    importing.value = false;
  }
}

async function exportOpml(): Promise<void> {
  exporting.value = true;
  try {
    const blob = await subscriptions.exportOpml();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "yutooob-subscriptions.opml";
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (e: any) {
    toast.show(e?.message ?? "Could not export subscriptions", "error");
  } finally {
    exporting.value = false;
  }
}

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

    <section class="space-y-3">
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">Channels</h2>
        <div class="flex items-center gap-2">
          <input
            ref="importInput"
            type="file"
            accept=".opml,.xml,text/x-opml,application/xml,text/xml"
            class="hidden"
            @change="importOpml"
          />
          <Button variant="outline" size="sm" :disabled="importing" @click="importInput?.click()">
            Import OPML
          </Button>
          <Button variant="outline" size="sm" :disabled="exporting" @click="exportOpml">
            Export OPML
          </Button>
        </div>
      </div>

      <p v-if="!subscriptions.channels.length" class="text-sm text-muted-foreground">
        Import an OPML file to bring over a list from YouTube or another reader.
      </p>

      <ul v-else class="divide-y rounded-lg border">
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
