import { useCallback, useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { rescueSidebarFocus } from '../../hooks/useSidebarHidden';
import { usedPointer } from '../../lib/inputModality';

/** Long enough that a pointer only passing the window's edge shows nothing. */
const REST_MS = 100;
/** How far past its right edge the pointer may stray before the sidebar goes. */
const SLACK = 24;

/**
 * The hidden sidebar, shown over the page for a moment: by resting the pointer on the window's left edge. It goes
 * when the pointer leaves it, on Escape, and once something in it opens a page.
 */
export function useSidebarPeek(hidden: boolean, width: number, nav: RefObject<HTMLElement | null>, page: unknown) {
  const [peek, setPeek] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  if (peek && !hidden) setPeek(false); // pinned: it is simply the sidebar again

  const close = useCallback(() => {
    rescueSidebarFocus();
    setPeek(false);
  }, []);

  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    close();
  }, [page, close]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, [hidden]);

  useEffect(() => {
    if (!peek) return;
    const onMove = (e: globalThis.PointerEvent) => {
      // A menu opened from a row reaches past the sidebar: it stays while the menu is open.
      if (e.clientX > width + SLACK && !nav.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close(); };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('keydown', onKey);
    };
  }, [peek, width, nav, close]);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const edge = {
    // A move, not an enter: after Escape the edge reappears under a resting pointer, which asks for nothing.
    onPointerMove: (e: PointerEvent) => {
      if (timer.current !== undefined || e.pointerType !== 'mouse' || e.buttons !== 0) return;
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        usedPointer(); // this is the pointer's doing, so it slides even right after typing
        setPeek(true);
      }, REST_MS);
    },
    onPointerLeave: cancel,
  };

  return { peek: peek && hidden, edge };
}
