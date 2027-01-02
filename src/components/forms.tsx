"use client";

import { Children, cloneElement, isValidElement, startTransition, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Check, Loader2, X } from "lucide-react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import type { FormState } from "@/app/actions";
import { useLocale } from "@/i18n/client";
import { Combobox } from "./combobox";
import { CustomSelect } from "./custom-select";
import { DateField } from "./date-field";
import { NotesInput } from "./notes-input";
import { EASE_EXIT, EASE_OUT } from "./motion";
import { useApplyChange } from "./use-apply-change";
import { useConfirm } from "./use-confirm";

export function ActionForm({ operation, children, label, onSuccess, className, embedded = false, danger = false, secondary = false }: {
  operation: string; children: ReactNode; label?: string; onSuccess?: () => void; className?: string; embedded?: boolean;
  /** The form deletes something: its button is red and needs a second click. */
  danger?: boolean;
  /** A side action next to the form's main one. */
  secondary?: boolean;
}) {
  const { t } = useLocale();
  const [state, action, pending] = useApplyChange();
  const { confirming, confirm, reset } = useConfirm();
  const [settledState, setSettledState] = useState<FormState | null>(null);
  const justSaved = Boolean(state.success && state !== settledState);
  useEffect(() => {
    if (!state.success || state === settledState) return;
    const timer = window.setTimeout(() => {
      onSuccess?.();
      setSettledState(state);
    }, onSuccess ? 260 : 1200);
    return () => window.clearTimeout(timer);
  }, [state, settledState, onSuccess]);
  const buttonState = pending ? "loading" : justSaved ? "success" : "idle";
  return <form className={className ?? "form-stack"} onSubmit={(event) => {
    event.preventDefault();
    if (pending || (danger && !confirm())) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }}>
    <input type="hidden" name="operation" value={operation} />
    {children}
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    {state.success && !onSuccess && !embedded && <p className="form-success" role="status">{state.message ?? t.common.saved}</p>}
    {!embedded && <div className="form-footer"><button className={`button ${danger ? "danger" : secondary ? "secondary" : "primary"} morph-button`} type="submit" disabled={pending} onBlur={reset}>
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={confirming && buttonState === "idle" ? "confirm" : buttonState}
          className="morph-button-inner"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.14, ease: EASE_OUT }}
        >
          {buttonState === "loading" && <><Loader2 size={15} className="spin" aria-hidden="true" /> {t.common.saving}</>}
          {buttonState === "success" && <><Check size={15} aria-hidden="true" /> {t.common.saved}</>}
          {buttonState === "idle" && (confirming ? t.common.confirmDelete : label ?? t.common.save)}
        </m.span>
      </AnimatePresence>
    </button></div>}
  </form>;
}

export function Field({ label, children, hint, help }: { label: string; children: ReactNode; hint?: string; help?: ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return <div className="field">{help ? <span className="field-label"><label htmlFor={id}>{label}</label>{help}</span> : <label htmlFor={id}>{label}</label>}
    {Children.map(children, (child) => {
      if (!isValidElement<{ type?: string; id?: string; "aria-describedby"?: string; ariaDescribedBy?: string }>(child)) return child;
      if (typeof child.type === "string" && ["input", "select", "textarea"].includes(child.type) && child.props.type !== "hidden") {
        return cloneElement(child, { id, "aria-describedby": hint ? hintId : undefined });
      }
      if (child.type === DateField || child.type === CustomSelect) return cloneElement(child, { id, ariaDescribedBy: hint ? hintId : undefined });
      if (child.type === Combobox || child.type === NotesInput) return cloneElement(child, { id });
      return child;
    })}
    {hint && <small id={hintId}>{hint}</small>}
  </div>;
}

/** Matches the space .dialog keeps free above and below. */
const dialogMargin = 16;

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { t } = useLocale();
  const reducedMotion = useReducedMotion();
  const ref = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  const [isSheet] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.("(max-width: 760px)").matches));
  // Once a form value was typed or chosen, a click beside the dialog doesn't close it, and Escape (Back on a phone) asks first.
  const used = useRef(false);
  const [askedToClose, setAskedToClose] = useState(false);
  const markUsed = () => { used.current = true; setAskedToClose(false); };
  const pressedBackdrop = useRef(false);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.showModal();
    return () => {
      queueMicrotask(() => {
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      });
    };
  }, []);
  // A centered dialog would jump up when its content grows. Keep the top edge still, and only move up when it would leave the screen.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || typeof ResizeObserver === "undefined") return;
    let top: number | null = null;
    const place = () => {
      if (window.matchMedia?.("(max-width: 760px)").matches) {
        dialog.style.removeProperty("--dialog-top");
        return;
      }
      const room = window.innerHeight - dialog.offsetHeight;
      top = Math.max(dialogMargin, top === null ? room / 2 : Math.min(top, room - dialogMargin));
      dialog.style.setProperty("--dialog-top", `${top}px`);
    };
    const center = () => { top = null; place(); };
    const observer = new ResizeObserver(place);
    observer.observe(dialog);
    window.addEventListener("resize", center);
    return () => { observer.disconnect(); window.removeEventListener("resize", center); };
  }, []);
  const handleClose = () => {
    if (closing) return;
    if (reducedMotion) {
      onClose();
      return;
    }
    setClosing(true);
    window.setTimeout(() => onClose(), 140);
  };
  const dismiss = () => {
    if (used.current && !askedToClose) setAskedToClose(true);
    else handleClose();
  };
  const hiddenPose = isSheet ? { opacity: 0, y: 28 } : { opacity: 0, scale: 0.97, y: 6 };
  const visiblePose = isSheet ? { opacity: 1, y: 0 } : { opacity: 1, scale: 1, y: 0 };
  const exitPose = isSheet ? { opacity: 0, y: 24 } : { opacity: 0, scale: 0.97, y: 4 };
  return <dialog ref={ref} className="dialog" aria-label={title} onCancel={(event) => {
      // A browser can refuse to keep the dialog open. Then it has to close here too.
      const canStay = event.cancelable;
      event.preventDefault();
      if (canStay) dismiss();
      else handleClose();
    }}
    onKeyDown={(event) => {
      // Handled here because browsers close a dialog on a second Escape without asking.
      if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (!event.repeat) dismiss();
    }}
    onPointerDown={(event) => { pressedBackdrop.current = event.target === event.currentTarget; }}
    onClick={(event) => { if (event.target === event.currentTarget && pressedBackdrop.current && !used.current) handleClose(); }}>
    <m.div
      className="dialog-content"
      style={closing ? { pointerEvents: "none" } : undefined}
      onInputCapture={markUsed}
      onChangeCapture={markUsed}
      onClickCapture={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('[role="option"], [role="gridcell"], .segmented-control button, .split-start, .split-add, .split-remove, .split-cancel')) markUsed();
      }}
      onKeyDownCapture={(event) => {
        if (["Tab", "Escape", "Shift", "Control", "Meta", "Alt"].includes(event.key)) return;
        const target = event.target instanceof Element ? event.target : null;
        if (target?.closest('input, textarea, select, [role="combobox"]')) markUsed();
      }}
      initial={hiddenPose}
      animate={closing ? exitPose : visiblePose}
      transition={closing ? { duration: 0.14, ease: EASE_EXIT } : { duration: 0.2, ease: EASE_OUT }}
    >
      <header><h2>{title}</h2><button type="button" className="icon-button" aria-label={t.common.closeDialog} onClick={handleClose}><X size={20} /></button></header>
      {askedToClose && <p className="dialog-unsaved" role="alert">{t.common.escapeAgain}</p>}
      {children}
    </m.div>
  </dialog>;
}

export function FormModal({ title, trigger, children, ...button }: {
  title: string; trigger: ReactNode; children: (close: () => void) => ReactNode;
} & Omit<ComponentProps<"button">, "children" | "onClick">) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return <><button type="button" {...button} onClick={() => setOpen(true)}>{trigger}</button>
    {open && <Modal title={title} onClose={close}>{children(close)}</Modal>}</>;
}
