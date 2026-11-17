import { ref, shallowRef, type Ref } from "vue";
import { isExpiredCursor } from "@/lib/api";
import type { PaginatedResponse } from "@/types";

export interface PagedList<T> {
  items: Ref<T[]>;
  loading: Ref<boolean>;
  loadingMore: Ref<boolean>;
  error: Ref<string | null>;
  continuation: Ref<string | null>;
  total: Ref<number | null>;
  load: () => Promise<void>;
  loadMore: () => Promise<void>;
}

/**
 * Cursor-paged list state shared by the channel tabs, the playlist page and
 * search. A first page replaces the list, "load more" appends, and only the
 * newest request may write results — so a quick tab switch cannot be
 * overwritten by a slower response.
 *
 * The server holds cursors in memory, so one can be gone while its list is
 * still on screen: a backend restart (a deploy) or the cursor's time-to-live
 * invalidates it. That used to strand the list — every further scroll answered
 * 410 and stopped — until the visitor reloaded the page. Such a list now
 * restarts from its first page, which is the state a reload would have
 * produced, and keeps paging.
 */
export function usePagedList<T>(
  fetchPage: (continuation?: string) => Promise<PaginatedResponse<T>>,
): PagedList<T> {
  const items = shallowRef<T[]>([]);
  const continuation = ref<string | null>(null);
  const total = ref<number | null>(null);
  const loading = ref(false);
  const loadingMore = ref(false);
  const error = ref<string | null>(null);

  let token = 0;

  async function load(): Promise<void> {
    const current = ++token;
    items.value = [];
    continuation.value = null;
    total.value = null;
    error.value = null;
    loading.value = true;

    try {
      const page = await fetchPage();
      if (current !== token) return;
      items.value = page.items;
      continuation.value = page.continuation ?? null;
      total.value = page.estimatedResults ?? null;
    } catch (e: any) {
      if (current === token) error.value = e?.message ?? "Could not load this list";
    } finally {
      if (current === token) loading.value = false;
    }
  }

  /**
   * Replace the list with a fresh first page because its cursor died. The items
   * on screen stay until the replacement arrives, so this costs one request and
   * no flicker; the caller keeps the old continuation otherwise.
   */
  async function restart(): Promise<void> {
    const current = ++token;

    try {
      const page = await fetchPage();
      if (current !== token) return;
      items.value = page.items;
      continuation.value = page.continuation ?? null;
      total.value = page.estimatedResults ?? null;
      error.value = null;
    } catch (e: any) {
      if (current === token) error.value = e?.message ?? "Could not load this list";
    }
  }

  async function loadMore(): Promise<void> {
    if (!continuation.value || loadingMore.value) return;

    const current = token;
    loadingMore.value = true;
    try {
      const page = await fetchPage(continuation.value);
      if (current !== token) return;
      items.value = [...items.value, ...page.items];
      continuation.value = page.continuation ?? null;
      total.value = page.estimatedResults ?? total.value;
    } catch (e: any) {
      if (current !== token) return;
      if (isExpiredCursor(e)) {
        // The list is still on screen but the server no longer knows its
        // cursor; starting over is the only way to keep loading.
        await restart();
        return;
      }
      error.value = e?.message ?? "Could not load more";
    } finally {
      // Clear the flag even when a newer request superseded this one: the flag
      // guards this list, not one request, and leaving it set would stop the
      // sentinel from ever firing again.
      loadingMore.value = false;
    }
  }

  return { items, continuation, total, loading, loadingMore, error, load, loadMore };
}
