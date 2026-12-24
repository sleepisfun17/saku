"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";

/** Must match `--month-page` in globals.css. */
const PAGE_HEIGHT = 350;
const STRIPS = 10;
const STRIP_HEIGHT = PAGE_HEIGHT / STRIPS;
const DURATION = 680;
/** Hides the hairline where two strips meet. */
const OVERLAP = 2;

export type Flip = { id: number; from: string; to: string };

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const easeInOut = (value: number) => (value < 0.5 ? 2 * value * value : 1 - (2 - 2 * value) ** 2 / 2);

/**
 * A wall-calendar page turn. The turning page is cut into strips, each hinged to the one above and bent a little further,
 * so the sheet curls. Going back plays the same turn in reverse. Starting another turn replaces the running one.
 */
export function MonthFlip({ month, flip, onEnd, renderPage }: {
  month: string;
  flip: Flip | null;
  onEnd: () => void;
  renderPage: (month: string, turning: boolean) => ReactNode;
}) {
  const reduced = useReducedMotion();
  const forward = flip ? flip.to > flip.from : true;
  const turning = flip && !reduced ? (forward ? flip.from : flip.to) : null;
  const beneath = turning && !forward ? flip!.from : month;
  const sheet = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLDivElement>(null);
  const flipId = flip?.id;

  useLayoutEffect(() => {
    if (flipId === undefined) return;
    if (reduced) {
      still.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], 180);
      onEnd();
      return;
    }
    const strips = [...sheet.current!.querySelectorAll<HTMLElement>(".flip-strip")];
    const draw = (progress: number) => {
      const turned = forward ? progress : 1 - progress;
      const lift = easeInOut(clamp((turned - 0.1) / 0.9)) * 180;
      const bend = Math.sin(Math.PI * Math.min(1, turned * 1.04)) * 13;
      const opacity = String(1 - clamp((turned - 0.8) / 0.2));
      let angle = 0;
      strips.forEach((strip, index) => {
        const turn = index ? bend * (index / STRIPS + 0.35) : lift;
        angle += turn;
        strip.style.transform = `rotateX(${turn}deg)`;
        const steepness = Math.sin((Math.min(180, angle) * Math.PI) / 180);
        // Fading the strips themselves: opacity on a parent would flatten the 3D.
        for (const face of [strip.children[0], strip.children[1]] as HTMLElement[]) {
          face.style.opacity = opacity;
          face.style.setProperty("--shade", (0.22 * steepness).toFixed(3));
        }
      });
      shade.current!.style.opacity = String(Math.sin(Math.PI * turned) * 0.8);
    };
    draw(0);
    let started: number | null = null;
    let frame = requestAnimationFrame(function step(now) {
      started ??= now;
      const progress = clamp((now - started) / DURATION);
      draw(progress);
      if (progress < 1) frame = requestAnimationFrame(step);
      else onEnd();
    });
    return () => cancelAnimationFrame(frame);
  }, [flipId, forward, reduced, onEnd]);

  const strip = (index: number): ReactNode => index < STRIPS && (
    <div className="flip-strip" style={{ top: index ? STRIP_HEIGHT : 0, height: STRIP_HEIGHT + (index < STRIPS - 1 ? OVERLAP : 0) }}>
      <div className="flip-face"><div style={{ top: -index * STRIP_HEIGHT } as CSSProperties}>{renderPage(turning!, true)}</div></div>
      <div className="flip-face flip-back" />
      {strip(index + 1)}
    </div>
  );

  return (
    <div className="month-stage">
      <div className="month-stack" aria-hidden="true" />
      <div className="month-stack" aria-hidden="true" />
      <div ref={still} inert={turning !== null}>{renderPage(beneath, false)}</div>
      {turning && <>
        <div ref={shade} className="flip-shade" aria-hidden="true" />
        <div key={flipId} ref={sheet} className="flip-sheet" aria-hidden="true" inert>{strip(0)}</div>
      </>}
    </div>
  );
}
