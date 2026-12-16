<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { Users } from "@lucide/vue";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";
import { useYouTube } from "@/composables/useYouTube";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useToast } from "@/composables/useToast";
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
import ChannelPlaylistShelf from "@/components/channel/ChannelPlaylistShelf.vue";
import ImportOpmlButton from "@/components/subscription/ImportOpmlButton.vue";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();
const { getChannel } = useYouTube();

useDocumentTitle("Channels");

const pendingChannel = ref<string | null>(null);
const exporting = ref(false);
const toast = useToast();
const fillingThumbnails = new Set<string>();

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

  await subscriptions.fetchSubscriptions();
});

/**
 * Imported channels start with no avatar snapshot. The per-channel endpoint
 * also refreshes the stored account snapshot, so asking it for a missing
 * image both fills the current list and fixes later loads. Batches keep a
 * large imported list from taking over the browser's connection pool.
 */
async function fillMissingThumbnails(): Promise<void> {
  const missing = subscriptions.channels.filter(
    (channel) => !channel.channelThumbnail && !fillingThumbnails.has(channel.channelId),
  );
  for (const channel of missing) {
    fillingThumbnails.add(channel.channelId);
  }

  for (let index = 0; index < missing.length; index += 8) {
    await Promise.allSettled(
      missing.slice(index, index + 8).map(async (channel) => {
        try {
          const profile = await getChannel(channel.channelId);
          const thumbnail = profile.thumbnails[0]?.url;
          if (thumbnail) subscriptions.setChannelThumbnail(channel.channelId, thumbnail);
        } catch {
          // A channel that no longer resolves keeps its placeholder.
        } finally {
          fillingThumbnails.delete(channel.channelId);
        }
      }),
    );
  }
}

watch(
  () => subscriptions.channels.map((channel) => channel.channelId).join(","),
  () => void fillMissingThumbnails(),
  { immediate: true },
);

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
    <h1 class="text-xl font-semibold">Channels</h1>
    <p class="text-sm text-muted-foreground mt-2">
      Sign in to follow channels and browse their playlists.
    </p>
    <Button class="mt-4" @click="auth.login()">Sign in</Button>
  </div>

  <div v-else class="p-4 space-y-8">
    <section class="space-y-3">
      <div class="flex items-center justify-between gap-3">
        <h1 class="text-xl font-semibold">Channels</h1>
        <div v-if="subscriptions.channels.length" class="flex items-center gap-2">
          <ImportOpmlButton variant="outline" size="sm" />
          <Button variant="outline" size="sm" :disabled="exporting" @click="exportOpml">
            Export OPML
          </Button>
        </div>
      </div>

      <p v-if="subscriptions.loading && !subscriptions.channels.length" class="space-y-2">
        <Skeleton class="h-16 w-full rounded-lg" />
      </p>
      <Empty v-else-if="!subscriptions.channels.length">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Users />
          </EmptyMedia>
          <EmptyTitle class="text-base">No subscriptions yet</EmptyTitle>
          <EmptyDescription>
            Import an OPML file to bring over the channels you follow from YouTube or another
            reader.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <ImportOpmlButton size="lg" class="h-10 w-full" />
        </EmptyContent>
      </Empty>
    </section>

    <section
      v-for="channel in subscriptions.channels"
      :key="channel.channelId"
      class="space-y-3"
      :data-testid="`channel-row-${channel.channelId}`"
    >
      <div class="flex items-center gap-3">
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
      </div>

      <ChannelPlaylistShelf :channel-id="channel.channelId" />
    </section>
  </div>
</template>
