export const themeStorageKey = "saku-theme";
export const themePreferences = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof themePreferences)[number];

export function themePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** Keeps the browser and PWA title bar on the chosen theme, not only the system one. */
export function syncThemeColor() {
  const nav = getComputedStyle(document.documentElement).getPropertyValue("--nav").trim();
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute("content", nav);
}

export function applyTheme(next: ThemePreference) {
  const root = document.documentElement;
  root.dataset.themePreference = next;
  root.dataset.theme = next === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : next;
  syncThemeColor();
}

export const initializeTheme = `(() => {
  let preference;
  try { preference = localStorage.getItem(${JSON.stringify(themeStorageKey)}); } catch {}
  if (preference !== "light" && preference !== "dark") preference = "system";
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  root.dataset.theme = preference === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : preference;
})();`;
