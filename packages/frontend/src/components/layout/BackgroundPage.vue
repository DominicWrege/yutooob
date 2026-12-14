<script setup lang="ts">
import { reactive, provide, watch } from "vue";
import {
  RouterView,
  routeLocationKey,
  useRoute,
  type RouteLocationNormalizedLoaded,
} from "vue-router";

/**
 * Keeps the page behind a settings/about overlay alive and frozen at the
 * location it had when the overlay opened. The overlay route still has its
 * own URL, but pages underneath (and a playing video) do not see it.
 */
const route = useRoute();

function isOverlay(value: RouteLocationNormalizedLoaded): boolean {
  return value.meta.overlay === true;
}

const shown = reactive<RouteLocationNormalizedLoaded>(
  isOverlay(route)
    ? ({ ...route, matched: [] } as unknown as RouteLocationNormalizedLoaded)
    : ({ ...route } as RouteLocationNormalizedLoaded),
);

watch(
  () => route.fullPath,
  () => {
    if (!isOverlay(route)) Object.assign(shown, route);
  },
);

provide(routeLocationKey, shown);
</script>

<template>
  <RouterView :route="shown" />
</template>
