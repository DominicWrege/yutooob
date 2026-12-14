import type { Router } from "vue-router";

/**
 * Leave a temporary page such as Settings or About: return to wherever the
 * viewer came from, or fall back to the landing page when opened directly.
 */
export function leavePage(router: Router): void {
  const state = router.options.history.state as { back?: string | null } | undefined;
  if (state?.back) router.back();
  else void router.push("/");
}
