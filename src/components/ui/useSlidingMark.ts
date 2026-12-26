import { useLayoutEffect, useRef, type RefObject } from 'react';
import { slideFrom, type Box } from '../../lib/motion/motion';

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where a mark on its way from `from` to `to` is on screen now. */
export function midway(from: Box, to: Box, progress: number): Box {
  return {
    left: lerp(from.left, to.left, progress),
    top: lerp(from.top, to.top, progress),
    width: lerp(from.width, to.width, progress),
    height: lerp(from.height, to.height, progress),
  };
}

/**
 * The mark of the chosen one in a row (a tab's line, a segment's fill) slides from the last choice to the new one.
 * The mark is the chosen element's own `pseudo`, so without motion it is simply there. A choice made while it is on
 * its way starts from where it is. Give the returned ref to the row.
 */
export function useSlidingMark<T extends HTMLElement>(chosen: string | undefined, selector: string, pseudo: '::before' | '::after'): RefObject<T | null> {
  const row = useRef<T>(null);
  const last = useRef<{ el: Element; from: Box | null; run: Animation | null } | null>(null);

  useLayoutEffect(() => {
    const el = row.current?.querySelector(selector) ?? null;
    const was = last.current;
    if (!el || el === was?.el) { if (!el) last.current = null; return; }
    let from: Box | null = null;
    let run: Animation | null = null;
    // The last one can be gone: a deleted view's tab. Then there is nowhere to come from.
    if (was?.el.isConnected) {
      const place = was.el.getBoundingClientRect();
      const progress = was.run?.playState === 'running' ? was.run.effect?.getComputedTiming().progress ?? 1 : 1;
      from = was.from ? midway(was.from, place, progress) : place;
      run = slideFrom(el, from, 'move', pseudo);
    }
    last.current = { el, from, run };
  }, [chosen, selector, pseudo]);

  return row;
}
