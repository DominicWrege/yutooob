<script setup lang="ts">
import { computed, ref } from "vue";
import { Check, Plus } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";
import { useToast } from "@/composables/useToast";

const props = withDefaults(
  defineProps<{
    channel: { id: string; name: string; thumbnails: { url: string }[] };
    size?: "sm" | "default";
  }>(),
  { size: "default" },
);

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();
const pending = ref(false);
const toast = useToast();

const subscribed = computed(() => subscriptions.isSubscribed(props.channel.id));

async function toggle(): Promise<void> {
  // Subscribing needs a session; send anonymous visitors through sign-in and
  // back to the page they were on.
  if (!auth.isAuthenticated) {
    auth.login();
    return;
  }
  if (pending.value) return;

  pending.value = true;
  try {
    if (subscribed.value) {
      await subscriptions.unsubscribe(props.channel.id);
    } else {
      await subscriptions.subscribe(props.channel);
    }
  } catch (e: any) {
    toast.show(e?.message ?? "Could not update the subscription", "error");
  } finally {
    pending.value = false;
  }
}
</script>

<template>
  <Button
    :variant="subscribed ? 'outline' : 'default'"
    :size="size"
    class="gap-1 pt-0.5 pl-[9px] pr-[11px]"
    :disabled="pending"
    :aria-pressed="subscribed"
    @click="toggle"
  >
    <Check v-if="subscribed" :size="16" class="-translate-y-[1.5px]" />
    <Plus v-else :size="16" class="-translate-y-[1.5px]" />
    {{ subscribed ? "Subscribed" : "Subscribe" }}
  </Button>
</template>
