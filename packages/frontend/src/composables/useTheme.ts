import { useDark, useToggle } from "@vueuse/core";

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

export function useTheme() {
  return { isDark, toggleDark };
}
