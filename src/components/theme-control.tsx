"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useLocale } from "@/i18n/client";
import { EASE_EXIT, EASE_OUT } from "./motion";
import { applyTheme, syncThemeColor, themePreference, themePreferences, themeStorageKey, type ThemePreference } from "./theme-preference";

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
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const system = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const value = themePreference(root.dataset.themePreference);
      root.dataset.theme = value === "system" ? (system.matches ? "dark" : "light") : value;
      setPreference(value);
      syncThemeColor();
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
    const frame = requestAnimationFrame(() => {
      const selected = menuRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
        ?? menuRef.current?.querySelector<HTMLButtonElement>("button");
      selected?.focus();
    });
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node | null)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const closeAndFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const choose = (next: ThemePreference) => {
    applyTheme(next);
    setPreference(next);
    closeAndFocus();
    try {
      localStorage.setItem(themeStorageKey, next);
    } catch {}
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      closeAndFocus();
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const move = {
      ArrowDown: (current + 1) % buttons.length,
      ArrowUp: current <= 0 ? buttons.length - 1 : current - 1,
      Home: 0,
      End: buttons.length - 1,
    }[event.key];
    if (move !== undefined) {
      event.preventDefault();
      buttons[move]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAndFocus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  const Icon = modeIcons[preference];

  return (
    <div ref={rootRef} className="theme-control-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="theme-control"
        title={`${t.theme.appearance} · ${modeLabels[preference]}`}
        aria-label={`${t.theme.appearance}: ${modeLabels[preference]}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={onTriggerKeyDown}
      >
        <Icon size={17} aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open && (
          <m.div
            ref={menuRef}
            id={listboxId}
            className="custom-select-menu theme-menu"
            role="listbox"
            aria-label={t.theme.appearance}
            onKeyDown={onMenuKeyDown}
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
            exit={{ opacity: 0, scale: 0.96, y: -4, transition: { duration: 0.11, ease: EASE_EXIT } }}
          >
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
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
