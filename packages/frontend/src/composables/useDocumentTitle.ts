import { onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from "vue";

const APP_NAME = "Yutooob";

/**
 * Keep the browser tab in step with what the page is showing. Pages pass the
 * title they own (usually a ref while it loads); until it arrives — and on
 * routes that never call this at all — the tab shows the plain app name.
 *
 * The cleanup only resets the tab when this page's title is still applied: a
 * route swap can mount the next page before the old one unmounts, and the
 * leaving page must not overwrite the arriving page's title.
 */
export function useDocumentTitle(title: MaybeRefOrGetter<string | null | undefined>): void {
  let applied: string | null = null;

  watch(
    () => toValue(title)?.trim() || null,
    (value) => {
      applied = value ? `${value} - ${APP_NAME}` : APP_NAME;
      document.title = applied;
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    if (document.title === applied) document.title = APP_NAME;
  });
}
