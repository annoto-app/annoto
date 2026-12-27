import { useEffect, useRef, type MouseEvent } from 'react';
import { aimsAt, type Point } from './aimsAt';

/** How long the pointer rests on a row, on its way to the submenu, before the row is meant after all. */
const REST_MS = 200;

/**
 * Which row the pointer means in a menu with a submenu: cutting the corner over other rows toward the open
 * submenu does not leave it.
 */
export function useMenuPointer(point: (index: number) => void) {
  const last = useRef<Point | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);

  const over = (index: number, open: number | null, e: MouseEvent<HTMLElement>) => {
    stop();
    const sub = e.currentTarget.closest('.doc-slash-menu')?.querySelector('.doc-slash-menu--sub')?.getBoundingClientRect();
    const heading = open !== null && open !== index && !!sub && !!last.current && aimsAt(last.current, { x: e.clientX, y: e.clientY }, sub);
    if (heading) timer.current = window.setTimeout(() => point(index), REST_MS);
    else point(index);
  };
  const track = (e: MouseEvent) => { last.current = { x: e.clientX, y: e.clientY }; };

  return { over, track, stop };
}
