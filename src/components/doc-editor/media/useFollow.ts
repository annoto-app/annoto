import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { NOW_CLASS } from '../../../lib/editor/recordingTurns';
import { still } from '../../../lib/motion/motion';

/** Keys that scroll a region when the focus is in it. */
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);

/**
 * Keeps the turn being heard in the middle of the transcript's own scroll area, never scrolling the note, until the
 * person scrolls or clicks in it.
 */
export function useFollow(areaRef: RefObject<HTMLDivElement | null>) {
  const on = useRef(true);
  const [following, setFollowing] = useState(true);

  const reveal = useCallback(() => {
    const box = areaRef.current;
    const turn = on.current ? box?.querySelector<HTMLElement>(`.${NOW_CLASS}`) : null;
    if (!box || !turn || !box.clientHeight) return;
    const off = turn.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo?.({ top: box.scrollTop + off - (box.clientHeight - turn.offsetHeight) / 2, behavior: still() ? 'auto' : 'smooth' });
  }, [areaRef]);

  const set = useCallback((value: boolean) => { on.current = value; setFollowing(value); }, []);
  const follow = useCallback(() => { set(true); reveal(); }, [set, reveal]);
  const unfollow = useCallback(() => set(false), [set]);

  useEffect(() => {
    const box = areaRef.current;
    if (!box) return;
    // A time button is not browsing: it plays from there, and its arrows walk the times.
    const onTime = (e: Event) => !!(e.target as Element).closest?.('.rec-time');
    const onHand = (e: Event) => { if (!onTime(e)) unfollow(); };
    const onKey = (e: KeyboardEvent) => { if (SCROLL_KEYS.has(e.key) && !onTime(e)) unfollow(); };
    const hand = ['wheel', 'touchmove', 'pointerdown'] as const;
    hand.forEach((type) => box.addEventListener(type, onHand, { passive: true }));
    box.addEventListener('keydown', onKey);
    return () => {
      hand.forEach((type) => box.removeEventListener(type, onHand));
      box.removeEventListener('keydown', onKey);
    };
  }, [areaRef, unfollow]);

  return { following, follow, unfollow, reveal };
}
