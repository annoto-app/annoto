import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { slideFrom } from '../../lib/motion/motion';

/** Far enough to mean it, however slowly. */
const AWAY_PX = 60;
/** Fast enough to mean it, however short: a flick (px per ms). */
const FLICK = 0.11;
/** Less than this is a click with a shaky hand. */
const START_PX = 4;

/**
 * Swipe a thing off to either side. It follows the pointer exactly and fades as it goes; a flick or a long enough
 * pull sends it away, anything less and it settles back. Presses on its buttons stay theirs.
 */
export function useSwipeAway(onAway: () => void) {
  const from = useRef<{ id: number; x: number; at: number } | null>(null);

  const end = (e: ReactPointerEvent<HTMLElement>, away: boolean) => {
    const start = from.current;
    if (!start || e.pointerId !== start.id) return;
    from.current = null;
    const el = e.currentTarget;
    const x = e.clientX - start.x;
    if (away && (Math.abs(x) > AWAY_PX || (Math.abs(x) > START_PX && Math.abs(x) / Math.max(1, e.timeStamp - start.at) > FLICK))) { onAway(); return; }
    const seen = el.getBoundingClientRect();
    el.style.translate = '';
    el.style.opacity = '';
    slideFrom(el, seen, 'settle');
  };

  return {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || from.current || (e.target instanceof Element && e.target.closest('button'))) return;
      from.current = { id: e.pointerId, x: e.clientX, at: e.timeStamp };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const start = from.current;
      if (!start || e.pointerId !== start.id) return;
      const x = e.clientX - start.x;
      if (Math.abs(x) < START_PX) return;
      e.currentTarget.style.translate = `${x}px 0`;
      e.currentTarget.style.opacity = String(Math.max(0.2, 1 - Math.abs(x) / (AWAY_PX * 3)));
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => end(e, true),
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => end(e, false),
  };
}
