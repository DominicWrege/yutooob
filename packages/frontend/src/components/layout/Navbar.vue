<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Menu, Moon, Search, Sun } from "@lucide/vue";
import UserMenu from "@/components/layout/UserMenu.vue";
import { useUiStore } from "@/stores/ui";
import { useTheme } from "@/composables/useTheme";

const router = useRouter();
const ui = useUiStore();
const { isDark, toggleDark } = useTheme();
const query = ref("");

function handleSearch() {
  if (query.value.trim()) {
    router.push({ name: "search", query: { q: query.value.trim() } });
  }
}
</script>

<template>
  <header
    class="fixed top-0 left-0 right-0 z-50 h-16 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60"
  >
    <div class="flex h-full items-center gap-2 px-4 sm:gap-4 sm:px-6">
      <Button
        variant="ghost"
        size="icon"
        class="lg:hidden shrink-0"
        aria-label="Toggle navigation"
        @click="ui.toggleSidebar()"
      >
        <Menu :size="20" />
      </Button>

      <!-- Logo -->
      <RouterLink to="/" class="flex items-center gap-2 font-bold text-xl shrink-0">
        <span class="text-primary">▶</span>
        <span class="hidden sm:inline">Yutooob</span>
      </RouterLink>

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

      <UserMenu />
    </div>
  </header>
</template>
