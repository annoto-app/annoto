import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { letGo } from '../../../lib/motion/places';

/** How far the pointer goes before a press on a card is a drag. */
const START_PX = 5;
/** This near an edge of what scrolls, it scrolls, this much a frame. */
const EDGE_PX = 48;
const STEP_PX = 10;

interface Drag<C extends string> { id: string; over: C | null }

/** The nearest ancestor that scrolls along an axis. */
export function scroller(el: Element, axis: 'x' | 'y'): Element | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const room = axis === 'x' ? at.scrollWidth - at.clientWidth : at.scrollHeight - at.clientHeight;
    if (room > 1 && /auto|scroll/.test(getComputedStyle(at)[axis === 'x' ? 'overflowX' : 'overflowY'])) return at;
  }
  return null;
}

/** Which way to scroll with the pointer at `at` in a box from `start` to `end`: toward the edge it is near. */
export const edgeStep = (at: number, start: number, end: number): number => (at < start + EDGE_PX ? -STEP_PX : at > end - EDGE_PX ? STEP_PX : 0);

/**
 * Carrying a card to another column (an element with `data-col`): the card lifts and follows the pointer exactly, its
 * place stays marked, the column under it lights up. Let go over another column, `onDrop` runs at once and the card
 * settles where the list puts it; anywhere else, or with Esc, it settles back. For a mouse or a pen: a finger scrolls.
 */
export function useCardDrag<C extends string>(onDrop: (id: string, col: C) => void) {
  const [drag, setDrag] = useState<Drag<C> | null>(null);
  const abort = useRef<(() => void) | null>(null);
  useEffect(() => () => abort.current?.(), []);

  const pickUp = (e: ReactPointerEvent<HTMLElement>, id: string, col: C) => {
    const card = e.currentTarget;
    // Its checkbox and its date are controls of their own; what floats over the page is not the card at all.
    if (e.button !== 0 || e.pointerType === 'touch' || (e.target instanceof Element && (!card.contains(e.target) || e.target.closest('.an-tri, .date-btn')))) return;
    const [startX, startY] = [e.clientX, e.clientY];
    let [x, y] = [startX, startY];
    let carried: HTMLElement | null = null;
    let over: C | null = null;
    let frame = 0;

    const lift = () => {
      const box = card.getBoundingClientRect();
      carried = card.cloneNode(true) as HTMLElement;
      carried.removeAttribute('data-move');
      carried.setAttribute('aria-hidden', 'true');
      carried.inert = true;
      carried.classList.add('is-carried');
      Object.assign(carried.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.append(carried);
      document.documentElement.setAttribute('data-carrying', '');
      const [across, down] = [scroller(card, 'x'), scroller(card, 'y')];
      const scroll = () => {
        if (across) { const b = across.getBoundingClientRect(); across.scrollLeft += edgeStep(x, b.left, b.right); }
        if (down) { const b = down.getBoundingClientRect(); down.scrollTop += edgeStep(y, b.top, b.bottom); }
        find();
        frame = requestAnimationFrame(scroll);
      };
      frame = requestAnimationFrame(scroll);
    };
    const find = () => {
      const at = document.elementFromPoint?.(x, y)?.closest<HTMLElement>('[data-col]')?.dataset.col as C | undefined;
      const next = at && at !== col ? at : null;
      if (next !== over || !carried) { over = next; setDrag({ id, over }); }
    };
    const move = (ev: PointerEvent) => {
      [x, y] = [ev.clientX, ev.clientY];
      if (!carried) {
        if (Math.hypot(x - startX, y - startY) < START_PX) return;
        find();
        lift();
      }
      carried!.style.translate = `${x - startX}px ${y - startY}px`;
    };
    /** The click this press ends in would open the card. */
    const noClick = () => {
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
    };
    const end = (drop: boolean, held = false) => {
      cancelAnimationFrame(frame);
      for (const [type, fn] of listeners) window.removeEventListener(type, fn as EventListener, true);
      abort.current = null;
      if (!carried) return;
      const ghost = carried;
      const moves = drop && over !== null;
      document.documentElement.removeAttribute('data-carrying');
      // The mark on its place stays until it leaves it.
      setDrag({ id, over: null });
      // Esc: the button is still down, so the click comes when it is let go.
      if (held) window.addEventListener('pointerup', noClick, { capture: true, once: true });
      else noClick();
      letGo(card, ghost.getBoundingClientRect(), moves, () => { ghost.remove(); setDrag(null); });
      if (moves) onDrop(id, over!);
    };
    const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); };
    const up = () => end(true);
    const cancel = () => end(false);
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !carried) return;
      swallow(ev);
      end(false, true);
    };
    const listeners: [string, unknown][] = [['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['keydown', esc], ['dragstart', swallow]];
    for (const [type, fn] of listeners) window.addEventListener(type, fn as EventListener, true);
    abort.current = cancel;
  };

  return { carrying: drag?.id ?? null, over: drag?.over ?? null, pickUp };
}
