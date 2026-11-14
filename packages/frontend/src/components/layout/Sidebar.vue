<script setup lang="ts">
import { watch } from "vue";
import { useRoute } from "vue-router";
import { Home, TrendingUp, Users } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { useUiStore } from "@/stores/ui";

const ui = useUiStore();
const route = useRoute();

// A drawer that stays open after navigating is a trap on a phone.
watch(
  () => route.fullPath,
  () => ui.closeSidebar(),
);
</script>

<template>
  <!-- Backdrop only exists while the drawer is open, and only below lg. -->
  <div
    v-if="ui.sidebarOpen"
    class="fixed inset-x-0 top-16 bottom-0 z-30 bg-black/50 lg:hidden"
    @click="ui.closeSidebar()"
  />

  <aside
    :class="[
      'fixed top-16 left-0 bottom-0 z-40 w-64 border-r bg-background p-4 flex flex-col gap-1',
      'transition-transform duration-200 lg:translate-x-0',
      ui.sidebarOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full',
    ]"
  >
    <RouterLink to="/">
      <Button variant="ghost" class="w-full justify-start gap-3">
        <Home :size="20" />
        Home
      </Button>
    </RouterLink>

    <RouterLink to="/?tab=trending">
      <Button variant="ghost" class="w-full justify-start gap-3">
        <TrendingUp :size="20" />
        Trending
      </Button>
    </RouterLink>

    <RouterLink to="/subscriptions">
      <Button variant="ghost" class="w-full justify-start gap-3">
        <Users :size="20" />
        Subscriptions
      </Button>
    </RouterLink>

    <hr class="my-3" />

    <p class="px-3 text-xs text-muted-foreground">© 2026 Yutooob</p>
  </aside>
</template>
