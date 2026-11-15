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
 * Cursor-paged list state shared by the channel tabs and the playlist page.
 * A first page replaces the list, "load more" appends, a stale cursor stops
 * paging instead of retrying, and only the newest request may write results —
 * so a quick tab switch cannot be overwritten by a slower response.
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
      // A dead cursor is not worth reporting: keep what is shown and stop paging.
      if (isExpiredCursor(e)) continuation.value = null;
      else error.value = e?.message ?? "Could not load more";
    } finally {
      if (current === token) loadingMore.value = false;
    }
  }

  return { items, continuation, total, loading, loadingMore, error, load, loadMore };
}
