<script setup lang="ts">
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Info, Moon, Search, Settings, Sun } from "@lucide/vue";
import UserMenu from "@/components/layout/UserMenu.vue";
import { useTheme } from "@/composables/useTheme";
import { leavePage } from "@/lib/navigation";

const router = useRouter();
const route = useRoute();
const { isDark, toggleDark } = useTheme();
const query = ref("");

function handleSearch() {
  if (query.value.trim()) {
    router.push({ name: "search", query: { q: query.value.trim() } });
  }
}

/** Clicking a temporary page's icon again while it is open returns back. */
function onTemporaryPageClick(event: MouseEvent, routeName: string): void {
  if (route.name !== routeName) return;
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  event.preventDefault();
  leavePage(router);
}
</script>

<template>
  <header
    class="fixed top-0 left-0 right-0 z-50 h-16 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
  >
    <div class="flex h-full items-center gap-2 px-4 sm:gap-4 sm:px-6">
      <!-- Logo -->
      <RouterLink to="/" class="flex items-center gap-2 font-bold text-xl shrink-0">
        <img src="/favicon.svg" alt="" class="h-8 w-8" />
        <span class="hidden sm:inline">Yutooob</span>
      </RouterLink>

      <nav class="flex items-center gap-1 shrink-0">
        <RouterLink
          to="/subscriptions"
          class="rounded-md px-2 py-1 text-sm font-medium hover:bg-accent"
          active-class="bg-accent text-accent-foreground"
        >
          Subscriptions
        </RouterLink>
        <RouterLink
          to="/channels"
          class="rounded-md px-2 py-1 text-sm font-medium hover:bg-accent"
          active-class="bg-accent text-accent-foreground"
        >
          Channels
        </RouterLink>
      </nav>

      <!-- Search -->
      <form class="flex-1 min-w-0 max-w-2xl mx-auto flex gap-0" @submit.prevent="handleSearch">
        <Input v-model="query" placeholder="Search" class="rounded-r-none border-r-0" />
        <Button type="submit" variant="secondary" class="rounded-l-none" size="icon">
          <Search :size="18" />
        </Button>
      </form>

      <Button
        variant="ghost"
        size="icon"
        class="shrink-0"
        :aria-label="isDark ? 'Switch to light theme' : 'Switch to dark theme'"
        @click="toggleDark()"
      >
        <Sun v-if="isDark" :size="18" />
        <Moon v-else :size="18" />
      </Button>

      <Button as-child variant="ghost" size="icon" class="shrink-0">
        <RouterLink
          to="/settings"
          aria-label="Settings"
          @click.capture="onTemporaryPageClick($event, 'settings')"
        >
          <Settings :size="18" />
        </RouterLink>
      </Button>

      <Button as-child variant="ghost" size="icon" class="shrink-0">
        <RouterLink
          to="/about"
          aria-label="About Yutooob"
          @click.capture="onTemporaryPageClick($event, 'about')"
        >
          <Info :size="18" />
        </RouterLink>
      </Button>

      <UserMenu />
    </div>
  </header>
</template>
