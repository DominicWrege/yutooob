import { ref } from "vue";
import { defineStore } from "pinia";

/** Layout state that outlives a single component. */
export const useUiStore = defineStore("ui", () => {
  const sidebarOpen = ref(false);

  function toggleSidebar(): void {
    sidebarOpen.value = !sidebarOpen.value;
  }

  function closeSidebar(): void {
    sidebarOpen.value = false;
  }

  return { sidebarOpen, toggleSidebar, closeSidebar };
});
