let preparing = false;

// Only warm the shared code and session. A hover must never request a video,
// mint its token or record a view.
export function preparePlayback(): void {
  if (preparing) return;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;

  preparing = true;
  void Promise.all([
    import("@/pages/WatchPage.vue"),
    import("@/composables/useInnertube").then(({ getInnertube }) => getInnertube()),
  ]).catch(() => {
    preparing = false;
  });
}
