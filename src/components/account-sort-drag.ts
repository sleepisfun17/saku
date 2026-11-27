"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

type Item = { kind: "account" | "group"; id: string; name: string };
type Point = { x: number; y: number };
type Target = { groupId: string; accountId?: string; position: "before" | "after" | "inside" };
type Gesture = { item: Item; pointerId: number; start: Point; point: Point; active: boolean; dialog: HTMLDialogElement | null };

function targetAt(item: Item, { x, y }: Point): Target | null {
  const element = document.elementFromPoint(x, y);
  const section = element?.closest<HTMLElement>("[data-organizer-group]");
  if (!section) return null;
  const groupId = section.dataset.organizerGroup ?? "";
  if (item.kind === "group" && (!groupId || groupId === item.id)) return null;

  const edge = item.kind === "group" ? section.querySelector(".organizer-group-heading")
    : element?.closest<HTMLElement>("[data-organizer-account]");
  if (!edge) return { groupId, position: "inside" };
  const accountId = edge.getAttribute("data-organizer-account") ?? undefined;
  if (item.kind === "account" && accountId === item.id) return null;
  const rect = edge.getBoundingClientRect();
  return { groupId, accountId, position: y < rect.top + rect.height / 2 ? "before" : "after" };
}

export function useAccountSortDrag(onDrop: (item: Item, target: Target) => void) {
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const [preview, setPreview] = useState<{ item: Item; point: Point; target: Target | null } | null>(null);

  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);

  function clear() {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    gesture.current = null;
    setPreview(null);
  }

  function show(dragging: Gesture) {
    setPreview({ item: dragging.item, point: dragging.point, target: targetAt(dragging.item, dragging.point) });
  }

  function scroll() {
    const dragging = gesture.current;
    if (!dragging?.active || !dragging.dialog) return;
    const { dialog, point: { x, y } } = dragging;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (x >= left && x <= right) {
      const distance = Math.min(top + 38 - y, 20);
      const bottomDistance = Math.min(y - bottom + 38, 20);
      const speed = distance > 0 ? -distance : Math.max(0, bottomDistance);
      if (speed) {
        const before = dialog.scrollTop;
        dialog.scrollTop += speed;
        if (dialog.scrollTop !== before) show(dragging);
      }
    }
    frame.current = requestAnimationFrame(scroll);
  }

  function start(event: PointerEvent<HTMLElement>, item: Item) {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const point = { x: event.clientX, y: event.clientY };
    gesture.current = { item, pointerId: event.pointerId, start: point, point, active: false,
      dialog: event.currentTarget.closest("dialog") };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  const handlers = {
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const dragging = gesture.current;
      if (!dragging || dragging.pointerId !== event.pointerId) return;
      dragging.point = { x: event.clientX, y: event.clientY };
      if (!dragging.active) {
        if (Math.hypot(dragging.point.x - dragging.start.x, dragging.point.y - dragging.start.y) < 5) return;
        dragging.active = true;
        frame.current = requestAnimationFrame(scroll);
      }
      show(dragging);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const dragging = gesture.current;
      if (!dragging || dragging.pointerId !== event.pointerId) return;
      const target = dragging.active ? targetAt(dragging.item, { x: event.clientX, y: event.clientY }) : null;
      clear();
      if (target) onDrop(dragging.item, target);
    },
    onPointerCancel(event: PointerEvent<HTMLElement>) {
      if (gesture.current?.pointerId === event.pointerId) clear();
    },
    onLostPointerCapture(event: PointerEvent<HTMLElement>) {
      if (gesture.current?.pointerId === event.pointerId) clear();
    },
  };

  return { preview, start, handlers };
}
