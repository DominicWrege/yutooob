import { createRouter, createWebHistory, type RouteLocationRaw } from "vue-router";
import { getContentPoToken } from "@/streaming/poToken";
import { useAuthStore } from "@/stores/auth";
import { basePath } from "@/lib/basePath";
import { DEFAULT_LANDING_URL, loadClientConfig } from "@/lib/clientConfig";

/**
 * "/" has no view of its own: the guard below always redirects. A route still
 * needs a component, and a stub keeps the landing decision in one place.
 */
const router = createRouter({
  history: createWebHistory(basePath),
  routes: [
    {
      path: "/",
      name: "home",
      component: { render: () => null },
    },
    {
      path: "/popular",
      name: "popular",
      component: () => import("@/pages/PopularPage.vue"),
    },
    {
      path: "/search",
      name: "search",
      component: () => import("@/pages/SearchPage.vue"),
    },
    {
      path: "/watch",
      name: "watch",
      beforeEnter(to) {
        // Mint the token while the browser downloads the player bundle.
        const id = to.query.v;
        if (typeof id === "string" && /^[A-Za-z0-9_-]{11}$/.test(id)) {
          void getContentPoToken(id).catch(() => {});
        }
      },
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
    {
      path: "/history",
      name: "history",
      component: () => import("@/pages/HistoryPage.vue"),
    },
    {
      path: "/channels",
      name: "channels",
      component: () => import("@/pages/ChannelsPage.vue"),
    },
    {
      path: "/about",
      name: "about",
      component: () => import("@/pages/AboutPage.vue"),
      meta: { overlay: true },
    },
    {
      path: "/settings",
      name: "settings",
      component: () => import("@/pages/SettingsPage.vue"),
      meta: { overlay: true },
    },
  ],
});

/**
 * Turn the configured landing path into a router location. An unknown path (the
 * operator configured a page that no longer exists) falls back to the built-in
 * default instead of leaving the visitor on a dead route.
 */
function landingLocation(landingUrl: string): RouteLocationRaw {
  const configured = router.resolve(landingUrl);
  const target = configured.matched.length > 0 ? configured : router.resolve(DEFAULT_LANDING_URL);

  return { path: target.path, query: target.query, hash: target.hash, replace: true };
}

router.beforeEach(async (to) => {
  if (to.name === "watch") to.meta.watchStartedAt = performance.now();
  if (to.path !== "/") return true;

  const auth = useAuthStore();
  // The first navigation happens before the app has asked who is signed in, and
  // the landing path is server configuration: fetch both in parallel.
  const [, clientConfig] = await Promise.all([
    auth.loaded ? Promise.resolve() : auth.fetchMe(),
    loadClientConfig(),
  ]);

  return auth.isAuthenticated
    ? { name: "subscriptions", replace: true }
    : landingLocation(clientConfig.landingUrl);
});

export default router;
