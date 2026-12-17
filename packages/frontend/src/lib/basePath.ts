/**
 * Path prefix the app is served under, e.g. `/youtube/`. The server writes it
 * into index.html's `<base href>`, so one build works under any path.
 */
export const basePath = new URL(document.baseURI).pathname.replace(/[^/]*$/, "");

/** Same-origin backend API root, e.g. `/youtube/api`. */
export const apiBase = `${basePath}api`;
