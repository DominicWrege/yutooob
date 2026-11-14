<script setup lang="ts">
import { onMounted } from "vue";
import Navbar from "@/components/layout/Navbar.vue";
import Sidebar from "@/components/layout/Sidebar.vue";
import Toaster from "@/components/ui/toast/Toaster.vue";
import { useAuthStore } from "@/stores/auth";

const auth = useAuthStore();

onMounted(() => {
  void auth.fetchMe();
});
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <Navbar />
    <div class="flex">
      <Sidebar />
      <main class="flex-1 pt-16 lg:pl-64">
        <RouterView />
      </main>
    </div>
    <Toaster />
  </div>
</template>
