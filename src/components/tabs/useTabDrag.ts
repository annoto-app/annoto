import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

/** How far the pointer goes before a press on a tab is a drag. */
const START_PX = 5;
const SETTLE_MS = 200;
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'; // --ease-out: WAAPI takes no custom property

interface Drag {
  id: string;
  /** Where it was picked up, and where it would land. */
  from: number;
  to: number;
  dx: number;
  /** What the others move by to open or close its place. */
  step: number;
}

/** Where a tab lands with its edges at `left` and `right`: past each other tab whose middle its near edge crossed. */
export function landing(centers: readonly number[], from: number, left: number, right: number): number {
  const before = centers.findIndex((c, i) => i < from && left < c);
  if (before !== -1) return before;
  const after = centers.findLastIndex((c, i) => i > from && right > c);
  return after === -1 ? from : after;
}

/**
 * Dragging a tab along the strip: it follows the pointer, held inside the strip, and the others slide aside to show
 * where it will land. Esc puts it back.
 */
export function useTabDrag(onMove: (id: string, index: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);

  const pickUp = (e: ReactPointerEvent<HTMLElement>, id: string, from: number) => {
    const el = e.currentTarget;
    const list = el.parentElement;
    if (e.button !== 0 || !list) return;
    const startX = e.clientX;
    // Measured as the drag starts, not on the press: the press may have scrolled the strip to show the tab.
    let strip: { own: DOMRect; centers: number[]; gap: number; min: number; max: number } | null = null;
    const measure = () => {
      const rects = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].map((t) => t.getBoundingClientRect());
      const own = rects[from];
      return {
        own,
        centers: rects.map((r) => r.left + r.width / 2),
        gap: rects.length > 1 ? rects[1].left - rects[0].right : 0,
        min: rects[0].left - own.left,
        max: rects[rects.length - 1].right - own.right,
      };
    };
    let now: Drag | null = null;

    const move = (ev: PointerEvent) => {
      const moved = ev.clientX - startX;
      if (!now && Math.abs(moved) < START_PX) return;
      strip ??= measure();
      const { own, centers, gap, min, max } = strip;
      const dx = Math.max(min, Math.min(max, moved));
      now = { id, from, to: landing(centers, from, own.left + dx, own.right + dx), dx, step: own.width + gap };
      setDrag(now);
    };
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      const last = now;
      setDrag(null);
      if (!last) return;
      if (drop && last.to !== from) onMove(id, last.to);
      // From where it was let go, it slides into its place.
      const at = el.getBoundingClientRect().left;
      requestAnimationFrame(() => {
        const slide = at - el.getBoundingClientRect().left;
        if (Math.abs(slide) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        el.animate?.([{ transform: `translateX(${slide}px)` }, { transform: 'none' }], { duration: SETTLE_MS, easing: EASE_OUT });
      });
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !now) return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  };

  const shift = (index: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (index === drag.from) return { transform: `translateX(${drag.dx}px)` };
    if (index > drag.from && index <= drag.to) return { transform: `translateX(${-drag.step}px)` };
    if (index < drag.from && index >= drag.to) return { transform: `translateX(${drag.step}px)` };
    return undefined;
  };

  return { dragging: drag?.id ?? null, pickUp, shift };
}
