import { createRouter, createWebHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";

/**
 * "/" has no view of its own: a signed-in user belongs on the subscription
 * feed, and everyone else gets the video that never gets old.
 */
const LANDING_VIDEO = "dQw4w9WgXcQ";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      name: "home",
      // Never rendered: the guard below always redirects. A route still needs a
      // component, and a stub keeps the landing decision in one place.
      component: { render: () => null },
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

router.beforeEach(async (to) => {
  if (to.path !== "/") return true;

  const auth = useAuthStore();
  // The first navigation happens before the app has asked who is signed in.
  if (!auth.loaded) await auth.fetchMe();

  return auth.isAuthenticated
    ? { name: "subscriptions", replace: true }
    : { name: "watch", query: { v: LANDING_VIDEO }, replace: true };
});

export default router;
