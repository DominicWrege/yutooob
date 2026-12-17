import { useDark, useToggle } from "@vueuse/core";
import { watchEffect } from "vue";

/**
 * One shared theme state: `useDark` puts `dark` on <html>, which is what the
 * `@custom-variant dark` rule in style.css keys off. index.html applies the
 * same class before the first paint so there is no white flash.
 */
const isDark = useDark({
  storageKey: "yutooob-theme",
  valueDark: "dark",
  valueLight: "light",
});

const toggleDark = useToggle(isDark);

// The theme-color metas follow the OS; the in-app toggle has to win, or the
// installed app's title bar keeps the other theme's colour.
watchEffect(() => {
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", isDark.value ? "#0a0a0a" : "#ffffff");
  }
});

export function useTheme() {
  return { isDark, toggleDark };
}
