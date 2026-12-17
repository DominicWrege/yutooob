import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import router from "./router";
import "./style.css";

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.mount("#app");

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  // Resolved against <base href>, so the worker's scope is BASE_PATH.
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
