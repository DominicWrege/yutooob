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
      path: "/search",
      name: "search",
      component: () => import("@/pages/SearchPage.vue"),
    },
    {
      path: "/watch",
      name: "watch",
      component: () => import("@/pages/WatchPage.vue"),
    },
    {
      path: "/channel/:id",
      name: "channel",
      component: () => import("@/pages/ChannelPage.vue"),
    },
    {
      path: "/playlist/:id",
      name: "playlist",
      component: () => import("@/pages/PlaylistPage.vue"),
    },
    {
      path: "/subscriptions",
      name: "subscriptions",
      component: () => import("@/pages/SubscriptionsPage.vue"),
    },
  ],
});

export default router;
