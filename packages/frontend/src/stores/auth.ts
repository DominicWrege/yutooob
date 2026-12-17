import { computed, ref } from "vue";
import { defineStore } from "pinia";
import { api } from "@/lib/api";
import type { AuthUser } from "@/types";
import { apiBase } from "@/lib/basePath";

/**
 * Session state for the SPA. There are no tokens in the browser: the backend
 * holds an HttpOnly cookie and this store only mirrors `/api/auth/me`.
 */
export const useAuthStore = defineStore("auth", () => {
  const user = ref<AuthUser | null>(null);
  const local = ref(false);
  const loaded = ref(false);
  const loading = ref(false);

  const isAuthenticated = computed(() => user.value !== null);

  async function fetchMe(): Promise<void> {
    loading.value = true;
    try {
      const data = await api.get<{ user: AuthUser; local?: boolean }>("/auth/me");
      user.value = data.user;
      local.value = data.local ?? false;
    } catch {
      user.value = null;
    } finally {
      loading.value = false;
      loaded.value = true;
    }
  }

  /** Full-page redirect: the backend starts the OIDC flow with Authelia. */
  function login(returnTo?: string): void {
    const target = returnTo ?? window.location.pathname + window.location.search;
    window.location.assign(`${apiBase}/auth/login?returnTo=${encodeURIComponent(target)}`);
  }

  async function logout(): Promise<void> {
    if (local.value) return;
    try {
      await api.post("/auth/logout");
    } catch {
      // Even if the request fails, drop the local view of the session.
    }
    user.value = null;
  }

  return { user, local, loaded, loading, isAuthenticated, fetchMe, login, logout };
});
