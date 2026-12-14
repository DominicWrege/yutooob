<script setup lang="ts">
import { LogIn, LogOut } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();

async function signOut(): Promise<void> {
  await auth.logout();
  subscriptions.reset();
}
</script>

<template>
  <div class="shrink-0 flex items-center justify-end gap-2 sm:w-40">
    <template v-if="auth.user">
      <span
        class="hidden sm:inline text-sm text-muted-foreground truncate max-w-24"
        :title="auth.user.email ?? auth.user.username"
      >
        {{ auth.user.name || auth.user.username }}
      </span>
      <Button variant="ghost" size="sm" class="gap-2" aria-label="Sign out" @click="signOut">
        <LogOut :size="16" />
        <span class="hidden sm:inline">Sign out</span>
      </Button>
    </template>

    <Button
      v-else
      variant="secondary"
      size="sm"
      class="gap-2"
      aria-label="Sign in"
      @click="auth.login()"
    >
      <LogIn :size="16" />
      <span class="hidden sm:inline">Sign in</span>
    </Button>
  </div>
</template>
