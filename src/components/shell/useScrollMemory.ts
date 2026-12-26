import { useLayoutEffect, type RefObject } from 'react';
import { useStore } from 'zustand';
import { useOptionalLayoutStore } from '../../stores/NavContext';
import { activeTab } from '../../stores/useLayoutStore';
import { targetKey } from '../../lib/nav/target';

/** A note's text, links and pictures arrive one after the other: how long to go on putting the page back. */
const GIVE_UP_MS = 1500;
/** Frames the page must stay put before it counts as back. */
const STEADY_FRAMES = 8;
const CLOSE_PX = 1;

const nowhere = { subscribe: () => () => {}, getState: () => null, getInitialState: () => null };

/** Back, Forward and switching tabs return to where the page was scrolled; a page just opened starts at its top. */
export function useScrollMemory(scroller: RefObject<HTMLElement | null>): void {
  const layout = useOptionalLayoutStore();
  const place = useStore(layout ?? nowhere, (s) => {
    const tab = s && activeTab(s);
    return tab ? `${tab.id}|${targetKey(tab.target)}` : '';
  });

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !layout) return;
    const { scrollTop, rememberScroll } = layout.getState();
    const want = scrollTop();
    let restoring = want > 0;
    let frame = 0;
    let steady = 0;
    const until = performance.now() + GIVE_UP_MS;
    const stop = () => { restoring = false; cancelAnimationFrame(frame); };
    const restore = () => {
      if (Math.abs(el.scrollTop - want) <= CLOSE_PX) steady += 1;
      else { steady = 0; el.scrollTop = want; }
      if (steady >= STEADY_FRAMES || performance.now() > until) stop();
      else frame = requestAnimationFrame(restore);
    };
    // Shorter while it loads, the page scrolls itself: only a scroll of the person's own is worth remembering.
    const onScroll = () => { if (!restoring) rememberScroll(el.scrollTop); };
    if (restoring) restore();
    el.addEventListener('scroll', onScroll, { passive: true });
    // The person moves first: the page is theirs.
    el.addEventListener('wheel', stop, { passive: true });
    el.addEventListener('pointerdown', stop);
    window.addEventListener('keydown', stop);
    return () => {
      stop();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', stop);
      el.removeEventListener('pointerdown', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [scroller, layout, place]);
}
