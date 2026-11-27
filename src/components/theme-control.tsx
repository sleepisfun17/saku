"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { themePreference, themePreferences, themeStorageKey, type ThemePreference } from "./theme-preference";

const modes = { system: { label: "System", icon: Monitor }, light: { label: "Light", icon: Sun }, dark: { label: "Dark", icon: Moon } };

export function ThemeControl() {
  const [preference, setPreference] = useState<ThemePreference>("system");
  useEffect(() => {
    const root = document.documentElement;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const value = themePreference(root.dataset.themePreference);
      root.dataset.theme = value === "system" ? (system.matches ? "dark" : "light") : value;
      setPreference(value);
    };
    const storageChanged = (event: StorageEvent) => {
      if (event.key !== themeStorageKey && event.key !== null) return;
      root.dataset.themePreference = themePreference(event.newValue);
      update();
    };
    update();
    system.addEventListener("change", update);
    window.addEventListener("storage", storageChanged);
    return () => {
      system.removeEventListener("change", update);
      window.removeEventListener("storage", storageChanged);
    };
  }, []);

  const Icon = modes[preference].icon;
  return <label className="theme-control" title={`Appearance · ${modes[preference].label}`}>
    <Icon size={17} aria-hidden="true" />
    <select aria-label="Appearance" value={preference} onChange={(event) => {
      const value = themePreference(event.target.value);
      const root = document.documentElement;
      root.dataset.themePreference = value;
      root.dataset.theme = value === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : value;
      setPreference(value);
      try { localStorage.setItem(themeStorageKey, value); } catch {}
    }}>
      {themePreferences.map((value) => <option key={value} value={value}>{modes[value].label}</option>)}
    </select>
  </label>;
}
