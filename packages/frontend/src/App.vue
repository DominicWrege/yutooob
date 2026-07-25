<script setup lang="ts">
import Navbar from "@/components/layout/Navbar.vue";
import Sidebar from "@/components/layout/Sidebar.vue";
</script>

<template>
  <div class="min-h-screen bg-background text-foreground">
    <Navbar />
    <div class="flex">
      <Sidebar />
      <main class="flex-1 pt-16 pl-64">
        <RouterView />
      </main>
    </div>
  </div>
</template>
