import { createRouter, createWebHistory } from "vue-router";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      name: "home",
      component: () => import("@/pages/HomePage.vue"),
    },
    {
      path: "/watch",
      name: "watch",
      component: () => import("@/pages/WatchPage.vue"),
    },
  ],
});

export default router;
