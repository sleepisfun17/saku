"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useLocale } from "@/i18n/client";
import { themePreference, themePreferences, themeStorageKey, type ThemePreference } from "./theme-preference";

const modeIcons = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

export function ThemeControl() {
  const { t } = useLocale();
  const modeLabels = { system: t.theme.system, light: t.theme.light, dark: t.theme.dark };
  const [preference, setPreference] = useState<ThemePreference>("system");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const choose = (next: ThemePreference) => {
    const root = document.documentElement;
    root.dataset.themePreference = next;
    root.dataset.theme = next === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : next;
    setPreference(next);
    setOpen(false);
    try {
      localStorage.setItem(themeStorageKey, next);
    } catch {}
  };

  const Icon = modeIcons[preference];

  return (
    <div ref={rootRef} className="theme-control-wrap">
      <button
        type="button"
        className="theme-control"
        title={`${t.theme.appearance} · ${modeLabels[preference]}`}
        aria-label={`${t.theme.appearance}: ${modeLabels[preference]}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Icon size={17} aria-hidden="true" />
      </button>
      {open && (
        <div className="custom-select-menu theme-menu" role="listbox" aria-label={t.theme.appearance}>
          {themePreferences.map((value) => {
            const ModeIcon = modeIcons[value];
            const selected = value === preference;
            return (
              <button
                key={value}
                type="button"
                role="option"
                aria-selected={selected}
                className={`custom-select-option ${selected ? "selected" : ""}`}
                onClick={() => choose(value)}
              >
                <span className="theme-option-label">
                  <ModeIcon size={14} aria-hidden="true" />
                  {modeLabels[value]}
                </span>
                {selected && <Check size={14} className="custom-select-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
