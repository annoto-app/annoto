import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { play, still } from '../../lib/motion/motion';
import { heldWidths } from './heldWidths';

interface Held {
  widths: Record<string, number>;
  /** Room kept after the last tab, so a scrolled strip does not slide as it gets shorter. */
  pad: number;
}

const tabsIn = (list: HTMLElement): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
const widthsOf = (list: HTMLElement): number[] => tabsIn(list).map((t) => t.getBoundingClientRect().width);
const fixed = (width: number) => ({ width: `${width}px`, minWidth: `${width}px`, maxWidth: `${width}px` });

/**
 * Tabs closed with the pointer keep their widths until it leaves the strip, so several close without moving the
 * mouse. A new tab lets go too.
 */
export function useHeldTabs(list: RefObject<HTMLDivElement | null>, ids: readonly string[]) {
  const [held, setHeld] = useState<Held | null>(null);
  if (held && ids.some((id) => held.widths[id] === undefined)) setHeld(null);

  /** Before the tab `id` is closed. */
  const hold = (id: string) => {
    const el = list.current;
    const at = ids.indexOf(id);
    if (!el || at === -1 || ids.length < 2) return;
    const tabs = tabsIn(el);
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    const next = heldWidths(widthsOf(el), at, gap);
    const rest = ids.filter((other) => other !== id);
    const scrolled = el.scrollLeft > 0 && tabs.length > 1;
    setHeld((now) => ({
      widths: Object.fromEntries(rest.map((other, i) => [other, next.widths[i]])),
      pad: scrolled ? (now?.pad ?? 0) + next.shrink : 0,
    }));
  };

  /** The widths ease back to their own. */
  const release = () => {
    const el = list.current;
    if (!el || !held) return;
    const from = widthsOf(el);
    flushSync(() => setHeld(null));
    if (still()) return;
    const to = widthsOf(el);
    tabsIn(el).forEach((tab, i) => {
      if (Math.abs(from[i] - to[i]) >= 1) play(tab, [fixed(from[i]), fixed(to[i])], 'move');
    });
  };

  const widthStyle = (id: string): CSSProperties | undefined => {
    const width = held?.widths[id];
    return width === undefined ? undefined : { ...fixed(width), flex: 'none' };
  };

  return { hold, release, widthStyle, pad: held?.pad ?? 0 };
}

/** Marks the sides of the strip that have tabs out of sight, for its fades (app.css). */
export function useEdgeFades(list: RefObject<HTMLDivElement | null>) {
  const mark = useRef(() => {});
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    mark.current = () => {
      const tabs = tabsIn(el);
      const own = el.getBoundingClientRect();
      // The tabs' edges, not the scroll width: the room kept after them is not a hidden tab.
      el.toggleAttribute('data-more-start', tabs.length > 0 && tabs[0].getBoundingClientRect().left < own.left - 1);
      el.toggleAttribute('data-more-end', tabs.length > 0 && tabs[tabs.length - 1].getBoundingClientRect().right > own.right + 1);
    };
    const run = () => mark.current();
    el.addEventListener('scroll', run, { passive: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(run);
    sizes?.observe(el);
    return () => { el.removeEventListener('scroll', run); sizes?.disconnect(); };
  }, [list]);
  // Tabs open, close and change title without the strip changing size.
  useLayoutEffect(() => mark.current());
}
