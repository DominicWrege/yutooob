<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search } from "@lucide/vue";

const router = useRouter();
const query = ref("");

function handleSearch() {
  if (query.value.trim()) {
    router.push({ name: "home", query: { q: query.value.trim() } });
  }
}
</script>

<template>
  <header class="fixed top-0 left-0 right-0 z-50 h-16 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
    <div class="flex h-full items-center gap-4 px-6">
      <!-- Logo -->
      <RouterLink to="/" class="flex items-center gap-2 font-bold text-xl shrink-0">
        <span class="text-primary">▶</span>
        <span>Yutooob</span>
      </RouterLink>

      <!-- Search -->
      <form class="flex-1 max-w-2xl mx-auto flex gap-0" @submit.prevent="handleSearch">
        <Input
          v-model="query"
          placeholder="Search"
          class="rounded-r-none border-r-0"
        />
        <Button type="submit" variant="secondary" class="rounded-l-none" size="icon">
          <Search :size="18" />
        </Button>
      </form>

      <!-- Right placeholder (auth later) -->
      <div class="w-24 shrink-0" />
    </div>
  </header>
</template>
