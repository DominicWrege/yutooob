<script setup lang="ts">
import { Home, TrendingUp, Users } from "@lucide/vue";
import { Button } from "@/components/ui/button";
</script>

<template>
  <aside class="fixed top-16 left-0 bottom-0 w-64 border-r bg-background p-4 flex flex-col gap-1">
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
