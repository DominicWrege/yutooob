<script setup lang="ts">
import { onMounted } from "vue";
import { useRoute } from "vue-router";
import BackgroundPage from "@/components/layout/BackgroundPage.vue";
import Navbar from "@/components/layout/Navbar.vue";
import Toaster from "@/components/ui/toast/Toaster.vue";
import { useAuthStore } from "@/stores/auth";
import { useSettingsStore } from "@/stores/settings";

const auth = useAuthStore();
const route = useRoute();
// Instantiated here so preferences are loaded (and follow sign-in/out) before
// any page reads them; the store watches the auth state itself.
useSettingsStore();

onMounted(() => {
  // The router already loads the session to answer "/", so only cold loads of
  // any other route need this.
  if (!auth.loaded) void auth.fetchMe();
});
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <Navbar />
    <main class="pt-28 sm:pt-16">
      <BackgroundPage />
      <RouterView v-if="route.meta.overlay === true" />
    </main>
    <Toaster />
  </div>
</template>
