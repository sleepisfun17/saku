"use client";

import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { m } from "motion/react";
import { EASE_EXIT, EASE_OUT } from "./motion";

export type MenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  /** Makes the item a switch that is on or off. */
  checked?: boolean;
  /** Draws a line above the item. */
  separated?: boolean;
  /** Why the action isn't available. The item stays listed, so the reason can be read. */
  blocked?: string;
  /** Return false to keep the menu open. */
  onSelect: () => void | false;
};

/** Where to open the menu, or null to leave the browser's own menu alone. */
export function menuPosition(event: MouseEvent<HTMLElement>): { x: number; y: number } | null {
  // Shift is the usual way past a page's menu. A long press on a touch screen selects text.
  if (event.shiftKey || (event.nativeEvent as PointerEvent).pointerType === "touch") return null;
  if ((event.target as Element).closest("input, textarea, a")) return null;
  if (event.clientX || event.clientY) return { x: event.clientX, y: event.clientY };
  // Some browsers give no position when the menu key opens it.
  const { left, bottom } = (event.target as Element).getBoundingClientRect();
  return { x: left, y: bottom };
}

/** A right-click or button menu. `alignRight` puts its right edge at `x`. Put it in an `AnimatePresence` to animate the way out. */
export function ContextMenu({ x, y, alignRight = false, label, items, onClose }: {
  x: number; y: number; alignRight?: boolean; label: string; items: MenuItem[]; onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const returnTo = useRef<Element | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

  // Beside the pointer, but never past the edge of the window.
  useLayoutEffect(() => {
    const element = menu.current!;
    element.style.left = `${Math.max(8, Math.min(alignRight ? x - element.offsetWidth : x, window.innerWidth - element.offsetWidth - 8))}px`;
    const fits = y + element.offsetHeight <= window.innerHeight - 8;
    element.style.top = `${fits ? y : Math.max(8, y - element.offsetHeight)}px`;
  }, [x, y, alignRight]);

  useEffect(() => {
    returnTo.current = document.activeElement;
    menu.current?.focus({ preventScroll: true });
    const close = () => closeRef.current();
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const buttons = [...event.currentTarget.querySelectorAll("button")];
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
    } else if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      if (returnTo.current instanceof HTMLElement) returnTo.current.focus({ preventScroll: true });
      onClose();
    }
  };

  return (
    <m.div
      ref={menu}
      className="context-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: EASE_OUT } }}
      exit={{ opacity: 0, scale: 0.96, y: -4, transition: { duration: 0.11, ease: EASE_EXIT } }}
    >
      {items.map(({ id, label: name, icon, danger, checked, separated, blocked, onSelect }) => (
        <button
          key={id}
          type="button"
          role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={checked}
          tabIndex={-1}
          aria-disabled={blocked ? true : undefined}
          className={[danger && "danger-text", separated && "separated"].filter(Boolean).join(" ") || undefined}
          onPointerMove={(event) => event.currentTarget.focus({ preventScroll: true })}
          onClick={() => {
            if (!blocked && onSelect() !== false) onClose();
          }}
        >
          {icon}
          <span>{name}{blocked && <small>{blocked}</small>}</span>
          {checked && <Check className="menu-check" size={17} strokeWidth={2.6} aria-hidden="true" />}
        </button>
      ))}
    </m.div>
  );
}
