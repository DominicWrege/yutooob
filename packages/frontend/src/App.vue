<script setup lang="ts">
import { onMounted } from "vue";
import Navbar from "@/components/layout/Navbar.vue";
import Toaster from "@/components/ui/toast/Toaster.vue";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();

onMounted(() => {
  // The router already loads the session to answer "/", so only cold loads of
  // any other route need this.
  if (!auth.loaded) void auth.fetchMe();
});
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <Navbar />
    <main class="pt-16">
      <RouterView />
    </main>
    <Toaster />
  </div>
</template>
