<script setup lang="ts">
import { computed } from "vue";
import { LogIn, LogOut } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuthStore } from "@/stores/auth";
import { useSubscriptionsStore } from "@/stores/subscriptions";

const auth = useAuthStore();
const subscriptions = useSubscriptionsStore();

const displayName = computed(() => auth.user?.name || auth.user?.username || "");
const username = computed(() => auth.user?.username ?? "");
const initials = computed(() => {
  const parts = displayName.value.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
});

async function signOut(): Promise<void> {
  await auth.logout();
  subscriptions.reset();
}
</script>

<template>
  <!-- Local mode is the single-user desktop app: there is no account to sign
       in or out of, so the avatar would only open an empty menu. -->
  <div v-if="!auth.local" class="flex shrink-0 items-center justify-end">
    <DropdownMenu v-if="auth.user" :modal="false">
      <DropdownMenuTrigger as-child>
        <Button
          variant="ghost"
          size="icon"
          class="rounded-full bg-secondary text-xs font-semibold text-secondary-foreground hover:bg-secondary/80"
          :aria-label="`Account menu for ${displayName}`"
          :title="displayName"
        >
          {{ initials }}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" class="w-56">
        <DropdownMenuLabel class="flex items-center gap-2 p-1.5 font-normal">
          <span
            class="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
            aria-hidden="true"
          >
            {{ initials }}
          </span>
          <span class="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {{ username }}
          </span>
        </DropdownMenuLabel>
        <template v-if="!auth.local">
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="signOut">
            <LogOut />
            <span>Sign out</span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenu>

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
