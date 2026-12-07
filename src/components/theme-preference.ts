export const themeStorageKey = "saku-theme";
export const themePreferences = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof themePreferences)[number];

export function themePreference(value: string | null | undefined): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function applyTheme(next: ThemePreference) {
  const root = document.documentElement;
  root.dataset.themePreference = next;
  root.dataset.theme = next === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : next;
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
