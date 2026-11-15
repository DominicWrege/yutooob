<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useYouTube } from "@/composables/useYouTube";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import type { NormalizedChannel } from "@/types";
import { formatCompactNumber } from "@/lib/utils";
import SubscribeButton from "@/components/channel/SubscribeButton.vue";
import ChannelVideosTab from "@/components/channel/ChannelVideosTab.vue";
import ChannelShortsTab from "@/components/channel/ChannelShortsTab.vue";
import ChannelPlaylistsTab from "@/components/channel/ChannelPlaylistsTab.vue";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import Skeleton from "@/components/ui/skeleton/Skeleton.vue";

const route = useRoute();
const { getChannel } = useYouTube();

const channel = ref<NormalizedChannel | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

useDocumentTitle(() => channel.value?.name);

function channelId(): string | undefined {
  return route.params.id as string | undefined;
}

async function load(id: string): Promise<void> {
  loading.value = true;
  error.value = null;
  try {
    channel.value = await getChannel(id);
  } catch (e: any) {
    error.value = e.message;
    channel.value = null;
  } finally {
    loading.value = false;
  }
}

watch(
  () => route.params.id as string | undefined,
  (id) => {
    if (id) void load(id);
  },
  { immediate: true },
);

function bestImage(images: { url: string }[] | undefined): string {
  return images?.[0]?.url ?? "";
}
</script>

<template>
  <div v-if="loading" class="p-4 space-y-4">
    <Skeleton class="h-32 rounded-lg" />
    <div class="flex items-center gap-4">
      <Skeleton class="size-20 rounded-full" />
      <div class="space-y-2">
        <Skeleton class="h-6 w-48" />
        <Skeleton class="h-4 w-32" />
      </div>
    </div>
  </div>

  <div v-else-if="error" class="p-4 text-destructive">{{ error }}</div>

  <div v-else-if="channel">
    <!-- The banner image is a wide strip (2560x424 from YouTube). Matching that
         aspect ratio shows all of it; a fixed pixel height cropped the artwork
         on wide viewports. -->
    <div
      data-testid="channel-banner"
      class="relative aspect-[3/1] overflow-hidden bg-gradient-to-r from-muted to-muted/40 sm:aspect-[6/1]"
    >
      <img
        v-if="channel.banner.length"
        :src="bestImage(channel.banner)"
        alt=""
        class="h-full w-full object-cover"
      />
    </div>

    <!-- Lift the header above the banner: the banner is positioned, so without
         this the avatar's overlapping half was painted behind it and clipped. -->
    <div class="relative z-10 px-4 pb-2">
      <div class="flex flex-col sm:flex-row sm:items-center gap-4 -mt-10">
        <img
          data-testid="channel-avatar"
          :src="bestImage(channel.thumbnails)"
          :alt="channel.name"
          class="size-20 rounded-full border-4 border-background object-cover bg-muted"
        />
        <div class="flex-1 min-w-0 sm:pt-10">
          <h1 class="text-xl font-bold truncate">{{ channel.name }}</h1>
          <p class="text-sm text-muted-foreground">
            <span v-if="channel.handle">{{ channel.handle }} · </span>
            {{ formatCompactNumber(channel.subscriberCount) }} subscribers
            <span v-if="channel.videoCount">
              · {{ formatCompactNumber(channel.videoCount) }} videos</span
            >
          </p>
        </div>
        <div class="sm:pt-10">
          <SubscribeButton :channel="channel" />
        </div>
      </div>

      <p v-if="channel.description" class="text-sm text-muted-foreground mt-4 line-clamp-3">
        {{ channel.description }}
      </p>
    </div>

    <!-- Tab contents mount on activation, so a tab only fetches when opened. -->
    <Tabs default-value="videos" class="mt-2">
      <TabsList class="mx-4">
        <TabsTrigger value="videos">Videos</TabsTrigger>
        <TabsTrigger v-if="channel.hasShorts" value="shorts">Shorts</TabsTrigger>
        <TabsTrigger v-if="channel.hasPlaylists" value="playlists">Playlists</TabsTrigger>
      </TabsList>

      <TabsContent value="videos">
        <ChannelVideosTab :channel-id="channel.id" />
      </TabsContent>
      <TabsContent value="shorts">
        <ChannelShortsTab :channel-id="channel.id" />
      </TabsContent>
      <TabsContent value="playlists">
        <ChannelPlaylistsTab :channel-id="channel.id" />
      </TabsContent>
    </Tabs>
  </div>
</template>
