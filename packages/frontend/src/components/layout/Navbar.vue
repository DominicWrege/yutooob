<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import { useMediaQuery } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import { Flame, History, Info, ListVideo, Moon, Settings, Sun, Users } from "@lucide/vue";
import SearchBox from "@/components/layout/SearchBox.vue";
import UserMenu from "@/components/layout/UserMenu.vue";
import { useTheme } from "@/composables/useTheme";
import { basePath } from "@/lib/basePath";
import { leavePage } from "@/lib/navigation";
import { useAuthStore } from "@/stores/auth";

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const { isDark, toggleDark } = useTheme();
const isMobile = useMediaQuery("(max-width: 639px)");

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
    class="fixed top-0 left-0 right-(--scroll-lock-gap,0px) z-50 h-28 border-b bg-background/95 shadow-[0_1px_2px_0_rgb(0_0_0/0.06),0_4px_12px_-2px_rgb(0_0_0/0.1)] dark:border-white/15 dark:shadow-[0_1px_0_0_rgb(255_255_255/0.04),0_8px_20px_-4px_rgb(0_0_0/0.9)] backdrop-blur supports-[backdrop-filter]:bg-background/60 sm:h-16"
  >
    <template v-if="isMobile">
      <div class="flex h-14 items-center gap-2 px-4">
        <RouterLink to="/" class="flex shrink-0 items-center" aria-label="Yutooob">
          <img :src="`${basePath}favicon.svg`" alt="" class="h-8 w-8" />
        </RouterLink>

        <nav class="flex items-center gap-1 shrink-0">
          <RouterLink
            to="/subscriptions"
            aria-label="Subscriptions"
            class="rounded-md p-2 hover:bg-accent"
            active-class="bg-accent text-accent-foreground"
          >
            <ListVideo :size="18" />
          </RouterLink>
          <RouterLink
            v-if="auth.isAuthenticated"
            to="/history"
            aria-label="History"
            class="rounded-md p-2 hover:bg-accent"
            active-class="bg-accent text-accent-foreground"
          >
            <History :size="18" />
          </RouterLink>
          <RouterLink
            v-if="!auth.isAuthenticated"
            to="/popular"
            aria-label="Popular"
            class="rounded-md p-2 hover:bg-accent"
            active-class="bg-accent text-accent-foreground"
          >
            <Flame :size="18" />
          </RouterLink>
          <RouterLink
            to="/channels"
            aria-label="Channels"
            class="rounded-md p-2 hover:bg-accent"
            active-class="bg-accent text-accent-foreground"
          >
            <Users :size="18" />
          </RouterLink>
        </nav>

        <div class="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            :aria-label="isDark ? 'Switch to light theme' : 'Switch to dark theme'"
            @click="toggleDark()"
          >
            <Sun v-if="isDark" :size="18" />
            <Moon v-else :size="18" />
          </Button>

          <Button as-child variant="ghost" size="icon">
            <RouterLink
              to="/settings"
              aria-label="Settings"
              @click.capture="onTemporaryPageClick($event, 'settings')"
            >
              <Settings :size="18" />
            </RouterLink>
          </Button>

          <Button as-child variant="ghost" size="icon">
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
      </div>

      <div class="flex h-14 items-center border-t px-4">
        <SearchBox class="min-w-0 flex-1" />
      </div>
    </template>

    <div v-else class="flex h-full items-center gap-4 px-6">
      <!-- Logo -->
      <RouterLink to="/" class="flex items-center gap-2 font-bold text-xl shrink-0">
        <img :src="`${basePath}favicon.svg`" alt="" class="h-8 w-8" />
        <span>Yutooob</span>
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
          v-if="auth.isAuthenticated"
          to="/history"
          class="rounded-md px-2 py-1 text-sm font-medium hover:bg-accent"
          active-class="bg-accent text-accent-foreground"
        >
          History
        </RouterLink>
        <RouterLink
          v-if="!auth.isAuthenticated"
          to="/popular"
          class="rounded-md px-2 py-1 text-sm font-medium hover:bg-accent"
          active-class="bg-accent text-accent-foreground"
        >
          Popular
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
      <SearchBox class="relative flex-1 min-w-0 max-w-2xl mx-auto" />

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
