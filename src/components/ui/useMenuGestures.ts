import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

/** Letters typed closer together than this are one search. */
const TYPE_MS = 700;
/** A press that moved less than this is a click, which leaves the menu open. */
const SLIDE_PX = 4;

interface Menu {
  root: RefObject<HTMLElement | null>;
  pop: RefObject<HTMLElement | null>;
  open: () => void;
  close: () => void;
}

/** A system menu's two gestures: press, slide to an item and release; type its first letters. */
export function useMenuGestures({ root, pop, open, close }: Menu) {
  const opened = useRef(false);
  const typed = useRef({ text: '', at: 0 });

  const press = (e: PointerEvent, isOpen: boolean) => {
    opened.current = false;
    // A finger keeps the click: it scrolls, and has no slide to speak of.
    if (isOpen || e.button !== 0 || e.pointerType !== 'mouse') return;
    opened.current = true;
    open();
    const from = { x: e.clientX, y: e.clientY };
    document.addEventListener('pointerup', (up) => {
      if (Math.hypot(up.clientX - from.x, up.clientY - from.y) < SLIDE_PX || !(up.target instanceof Element)) return;
      const item = up.target.closest<HTMLElement>('[role="menuitem"]');
      if (item && pop.current?.contains(item)) item.click();
      else if (!root.current?.contains(up.target) && !pop.current?.contains(up.target)) close();
    }, { once: true });
  };

  /** The row the letters so far name, or null for a key that is not part of a search. */
  const typeAhead = (e: KeyboardEvent, labels: readonly string[]): number | null => {
    if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return null;
    const now = Date.now();
    const text = now - typed.current.at < TYPE_MS ? typed.current.text : '';
    if (e.key === ' ' && !text) return null; // a space on its own picks the row, as on any button
    e.preventDefault();
    e.stopPropagation();
    typed.current = { text: text + e.key.toLowerCase(), at: now };
    const found = labels.findIndex((label) => label.toLowerCase().startsWith(typed.current.text));
    return found === -1 ? null : found;
  };

  return { press, pressedOpen: () => opened.current, typeAhead };
}
